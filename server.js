// 포크와 케이크 — 게임 서버 (Render 등 Node 호스팅용)
// 서버가 진행자 역할을 합니다: 역할 배정, 밤/낮 판정, 타이머, 승리 판정.
// 각 플레이어에게는 자기 비밀 정보만 보냅니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const E = require('./engine.js');

const PORT = process.env.PORT || 3000;
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/engine.js': 'engine.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const f = FILES[url.pathname];
  if (!f) { res.writeHead(404); return res.end('not found'); }
  fs.readFile(path.join(__dirname, f), (err, buf) => {
    if (err) { res.writeHead(500); return res.end('error'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)], 'cache-control': 'no-cache' });
    res.end(buf);
  });
});

// rooms: name -> { peers: Map(peerId -> {ws, pid, presence}), G, sent: Map(pid -> json), auto, empty }
const rooms = new Map();
function getRoom(name) {
  let r = rooms.get(name);
  if (!r) { r = { name, peers: new Map(), G: E.lobby(), sent: new Map(), auto: null, empty: null }; rooms.set(name, r); }
  if (r.empty) { clearTimeout(r.empty); r.empty = null; }
  return r;
}
const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
function broadcast(room, obj) { const s = JSON.stringify(obj); for (const p of room.peers.values()) if (p.ws.readyState === 1) p.ws.send(s); }

// 공개 상태 + 각자 비밀 상태 보내기 (force: 바뀌지 않았어도 보냄)
function push(room, only) {
  const G = room.G;
  const pub = { t: 'msg', topic: 'pub', data: E.pubState(G) };
  for (const p of room.peers.values()) {
    if (only && p !== only) continue;
    send(p.ws, pub);
    const s = G.seats && G.seats.find(x => x.pid === p.pid);
    if (s) send(p.ws, { t: 'msg', topic: 'me', data: E.privState(G, s) });
  }
}
function joined(room) {
  const m = new Map();
  for (const p of room.peers.values()) {
    const pr = p.presence || {};
    if (pr.join && p.pid && !m.has(p.pid)) m.set(p.pid, { pid: p.pid, nick: String(pr.nick || '이름없음').slice(0, 12) });
  }
  return [...m.values()];
}
function afterChange(room) {
  push(room);
  const G = room.G, ph = E.phId(G);
  if (E.allIn(G) && !room.auto) room.auto = setTimeout(() => { room.auto = null; if (E.phId(room.G) === ph) { E.advance(room.G); afterChange(room); } }, 1500);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const name = (url.searchParams.get('room') || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'main';
  const room = getRoom(name);
  const id = crypto.randomBytes(8).toString('hex');
  const peer = { ws, pid: null, presence: {} };
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'auth' && !peer.pid && typeof m.secret === 'string' && m.secret.length >= 16) {
      // 비밀값의 해시가 플레이어 id: 새로고침해도 같은 자리로 돌아옴, 남의 id는 흉내 못 냄
      peer.pid = crypto.createHash('sha256').update(m.secret).digest('hex').slice(0, 20);
      room.peers.set(id, peer);
      send(ws, { t: 'hello', peer: id, pid: peer.pid, room: name, peers: [...room.peers].map(([k, p]) => ({ peer: k, presence: p.presence })) });
      broadcast(room, { t: 'p', peer: id, presence: peer.presence });
      push(room, peer);
      return;
    }
    if (!peer.pid) return;
    if (m.t === 'presence' && m.p && typeof m.p === 'object') {
      peer.presence = { ...m.p, pid: peer.pid };
      if (JSON.stringify(peer.presence).length > 4096) return;
      broadcast(room, { t: 'p', peer: id, presence: peer.presence });
    } else if (m.t === 'act') {
      if (E.submit(room.G, peer.pid, m.data)) afterChange(room);
    } else if (m.t === 'start') {
      const G = room.G;
      if (G.phase !== 'lobby') return;
      const ps = joined(room);
      if (!ps.some(p => p.pid === peer.pid)) return send(ws, { t: 'msg', topic: 'err', data: '참가한 사람만 시작할 수 있어요.' });
      const cfg = m.cfg && typeof m.cfg === 'object' ? m.cfg : {};
      const err = E.start(G, ps, { forks: cfg.forks || 'auto', types: Array.isArray(cfg.types) && cfg.types.length ? cfg.types : E.suggestTypes(ps.length, cfg.forks) });
      if (err) return send(ws, { t: 'msg', topic: 'err', data: err });
      afterChange(room);
    } else if (m.t === 'reset') {
      const G = room.G;
      if (G.phase !== 'end') {
        // 진행 중에는 살아 있는 참가자 과반이 원해야 중단
        if (!G.seats) return;
        const alive = G.seats.filter(s => s.alive);
        if (!alive.some(s => s.pid === peer.pid)) return;
        G.stopVotes = G.stopVotes || {}; G.stopVotes[peer.pid] = 1;
        const n = alive.filter(s => G.stopVotes[s.pid]).length;
        if (n * 2 <= alive.length) { broadcast(room, { t: 'msg', topic: 'note', data: `게임 중단 찬성 ${n}/${alive.length}명 (과반이면 중단)` }); return; }
        E.abort(G); push(room); return;
      }
      room.G = E.lobby(); push(room);
    }
  });

  ws.on('close', () => {
    room.peers.delete(id);
    broadcast(room, { t: 'left', peer: id });
    if (!room.peers.size) room.empty = setTimeout(() => { if (!room.peers.size) rooms.delete(name); }, 30 * 60 * 1000);
  });
});

// 타이머: 시간이 다 되면 다음 단계로
setInterval(() => {
  for (const room of rooms.values()) {
    const G = room.G;
    if (G.deadline && Date.now() > G.deadline) { E.advance(G); afterChange(room); }
  }
}, 1000);
// 남은 시간 보정 + 늦게 온 사람 동기화
setInterval(() => { for (const room of rooms.values()) if (room.peers.size && room.G.phase !== 'lobby') push(room); }, 10000);
// 끊긴 연결 정리 + 프록시 유휴 종료 방지
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 25000);

server.listen(PORT, () => console.log(`포크와 케이크 서버: http://localhost:${PORT}`));
