// 포크와 케이크 — 중계 서버 (Render 등 Node 호스팅용)
// 페이지(index.html)를 보여 주고, 같은 방(?room=이름)에 접속한 사람들끼리 메시지를 전달만 합니다.
// 게임 판정과 비밀 정보 암호화는 진행자 브라우저에서 하므로 서버는 역할을 알 수 없습니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PAGE = path.join(__dirname, 'index.html');
const MAX_MSG = 16 * 1024;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url.pathname !== '/' && url.pathname !== '/index.html') { res.writeHead(404); return res.end('not found'); }
  fs.readFile(PAGE, (err, buf) => {
    if (err) { res.writeHead(500); return res.end('error'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(buf);
  });
});

// rooms: name -> { peers: Map(peerId -> {ws, presence}), host: peerId|null }
const rooms = new Map();
const HOST_TOPICS = new Set(['pub', 'pm']);

function getRoom(name) {
  if (!rooms.has(name)) rooms.set(name, { peers: new Map(), host: null });
  return rooms.get(name);
}
function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj) { const s = JSON.stringify(obj); for (const p of room.peers.values()) if (p.ws.readyState === 1) p.ws.send(s); }

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const name = (url.searchParams.get('room') || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'main';
  const room = getRoom(name);
  const id = crypto.randomBytes(8).toString('hex');
  room.peers.set(id, { ws, presence: {} });
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  send(ws, { t: 'hello', peer: id, room: name, peers: [...room.peers].map(([peer, p]) => ({ peer, presence: p.presence })) });
  broadcast(room, { t: 'p', peer: id, presence: {} });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'presence' && m.p && typeof m.p === 'object') {
      room.peers.get(id).presence = m.p;
      broadcast(room, { t: 'p', peer: id, presence: m.p });
    } else if (m.t === 'emit' && typeof m.topic === 'string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(m.topic)) {
      // 진행자 전용 주제: 처음 보낸 사람이 진행자가 되고, 그 사람이 나갈 때까지 다른 사람은 못 보냄
      if (HOST_TOPICS.has(m.topic)) {
        if (room.host && room.host !== id && room.peers.has(room.host)) return send(ws, { t: 'ack', id: m.id, ok: false, code: 'not_permitted' });
        room.host = id;
      }
      send(ws, { t: 'ack', id: m.id, ok: true });
      broadcast(room, { t: 'msg', peer: id, topic: m.topic, data: m.data });
    } else if (m.t === 'release' && room.host === id) {
      room.host = null;
    }
  });

  ws.on('close', () => {
    room.peers.delete(id);
    if (room.host === id) room.host = null;
    broadcast(room, { t: 'left', peer: id });
    if (!room.peers.size) rooms.delete(name);
  });
});

// 끊긴 연결 정리 + 프록시 유휴 종료 방지
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 25000);

server.listen(PORT, () => console.log(`포크와 케이크 서버: http://localhost:${PORT}`));
