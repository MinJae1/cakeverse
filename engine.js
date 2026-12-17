// 포크와 케이크 — 규칙 엔진 (브라우저와 Node 서버가 함께 씀)
(function (root) {
'use strict';
const CAKES = {
  green: { name: '녹차 케이크', d: '단 하루, 관찰한 번호를 지목한 번호들을 전체 공지합니다. 낮 검사에서 1회 일반인으로 나옵니다.' },
  choco: { name: '초코 케이크', d: '단 하루, 한 명의 입을 막아 낮 토론을 금지합니다. 초코 케이크를 먹은 포크는 다음 밤을 쉽니다.' },
  fruit: { name: '과일 케이크', d: '게임이 시작되면(첫 밤) 다른 케이크의 특수 능력 하나를 골라 복사하고, 그 밤부터 바로 씁니다. (디스플레이 복사 시 수동 보호 2회, 녹차 복사 시 공지만 가능하고 검사엔 케이크로 나옴)' },
  crepe: { name: '크레이프 케이크', d: '층층이 쌓여 한 번에 죽지 않습니다. 첫 공격은 알림 없이 버팁니다.' },
  birthday: { name: '생일 케이크', d: '포크에게 먹히면 포크에 대한 힌트가 공개됩니다.' },
  display: { name: '디스플레이 케이크', d: '매일 밤 한 명을 보호하며 관찰합니다. 같은 번호 연속 보호 금지, 자기 보호는 2번까지.' },
  carrot: { name: '당근 케이크', d: '단 하루, 자기 자신을 관찰하면 나를 보는 번호들의 정체를 알게 됩니다. 모든 케이크가 당근 케이크의 번호를 압니다.' }
};
const TYPES = Object.keys(CAKES);
const ROLE_TEXT = {
  fork: '밤마다 숨은 케이크를 찾아 먹습니다. 케이크를 지목하면 그 맛을 느낍니다. 정해진 밤 동안 연속으로 식사를 못 하면 굶어 죽습니다.',
  cake: '매일 밤 한 명을 관찰해 그를 노린 번호들을 확인합니다(자기 자신도 가능, 본인 번호 제외 알림).',
  normal: '포크의 첫 공격엔 죽지 않지만 두 번째 공격엔 죽습니다. 딱 한 번 누군가의 정체를 확인할 수 있습니다. 포크를 찾으면 포크가 되고, 생일 케이크를 찾으면 그 번호가 전체 공지됩니다.'
};
const NIGHT_MS = 90000, DAY_MS = 300000, VOTE_MS = 60000;
const PRIORITY = ['carrot', 'display', 'choco', 'crepe', 'birthday', 'green', 'fruit'];

const enc = new TextEncoder();
const bytes = o => enc.encode(JSON.stringify(o)).length;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8);
const has = (s, ab) => s.type === ab || s.copy === ab;
const seat = (G, n) => G.seats.find(s => s.n === n);
const phId = G => G.phase === 'lobby' ? 'l' : G.phase === 'end' ? 'e' : G.phase[0] + G.day;
const shortLabel = s => s.role === 'fork' ? '포크' : s.role === 'cake' ? CAKES[s.type].name : '일반인';
const fullLabel = s => s.role === 'fork' ? (s.acq ? '포크 (일반인에서 변함)' : '포크') : s.role === 'cake' ? CAKES[s.type].name + (s.copy ? ` (${CAKES[s.copy].name} 복사)` : '') : `일반인 (${s.bet === 'fork' ? '포크' : '케이크'} 베팅)`;
const team = s => s.role === 'normal' ? s.bet : s.role;
const plog = (G, s, t) => { s.plog.push(`${G.day}일차 · ${t}`); };
const publog = (G, t) => { G.log.push(t); };

function lobby() { return { gid: rid(), phase: 'lobby', day: 0, deadline: 0, log: [], subs: {} }; }
function forkCount(n, f) { return f === 'auto' || !f ? (n <= 7 ? 1 : 2) : +f; }
function suggestTypes(n, forksCfg) {
  const f = forkCount(n, forksCfg);
  let normals = Math.max(2, Math.min(7, Math.round(n * 0.3)));
  let cakes = Math.min(7, n - f - normals); if (cakes < 1) cakes = 1;
  return PRIORITY.slice(0, cakes);
}

// 게임 시작: 성공하면 null, 실패하면 이유 문자열
function start(G, players, cfg) {
  const N = players.length;
  if (N < 6 || N > 16) return `참가자가 ${N}명입니다. 6~16명이어야 시작할 수 있어요.`;
  const forks = forkCount(N, cfg.forks);
  const types = (cfg.types || []).filter((t, i, a) => TYPES.includes(t) && a.indexOf(t) === i);
  const cakes = types.length, normals = N - forks - cakes;
  if (cakes < 1 || cakes > 7) return '케이크 종류를 1~7개 골라 주세요.';
  if (normals < 2 || normals > 7) return `지금 구성이면 일반인이 ${normals}명이에요. 일반인은 2~7명이 되도록 케이크 종류 수를 조정해 주세요 (참가 ${N}명, 포크 ${forks}명).`;
  if (N <= 7 && forks > 1) return '7명까지는 포크가 1명입니다.';
  const roles = shuffle([...Array(forks)].map(() => ({ role: 'fork' })).concat(types.map(t => ({ role: 'cake', type: t })), [...Array(normals)].map(() => ({ role: 'normal' }))));
  const bets = shuffle([...Array(normals)].map((_, i) => i < Math.ceil(normals / 2) ? 'cake' : 'fork'));
  const ps = shuffle(players.slice());
  const lim = forks === 1 ? 3 : 2;
  const seats = ps.map((p, i) => { const r = roles[i]; return { n: i + 1, pid: p.pid, nick: p.nick, pk: p.pk || null, role: r.role, type: r.type || null, acq: false, alive: true, jail: false, hits: 0, layers: r.type === 'crepe' ? 1 : 0, hunger: 0, limit: lim, restNow: false, restNext: false, used: {}, selfLeft: 2, lastProt: null, heals: 0, copy: null, bet: r.role === 'normal' ? bets.pop() : null, partner: null, plog: [] }; });
  const fk = seats.filter(s => s.role === 'fork'); if (fk.length === 2) { fk[0].partner = fk[1].n; fk[1].partner = fk[0].n; }
  const present = types.filter(t => t !== 'fruit');
  Object.assign(G, { phase: 'night', day: 1, deadline: 0, seats, log: [], subs: {}, sil: 0, win: null, cnt: [cakes, forks, normals], copyOpts: present.length ? present : TYPES.filter(t => t !== 'fruit'), carrot: (seats.find(s => s.type === 'carrot') || {}).n || 0 });
  for (const s of seats) {
    plog(G, s, `당신은 ${shortLabel(s)}입니다.`);
    if (s.role === 'fork') plog(G, s, s.partner ? `다른 포크는 ${s.partner}번입니다. 2밤 연속 굶으면 죽습니다.` : '3밤 연속 굶으면 죽습니다.');
    if (s.role === 'cake' && G.carrot && s.type !== 'carrot') plog(G, s, `당근 케이크는 ${G.carrot}번입니다.`);
    if (s.role === 'normal') plog(G, s, `${s.bet === 'fork' ? '포크' : '케이크'} 팀에 베팅했습니다.`);
  }
  publog(G, `게임 시작 — 케이크 ${cakes}명, 포크 ${forks}명 (일반인 ${normals}명)`);
  startNight(G, 1);
  return null;
}
function startNight(G, k) { G.phase = 'night'; G.day = k; G.subs = {}; G.sil = 0; G.deadline = Date.now() + NIGHT_MS; publog(G, `— ${k}번째 밤이 되었습니다.`); }
function startDay(G) { G.phase = 'day'; G.subs = {}; G.deadline = Date.now() + DAY_MS; publog(G, `— ${G.day}일차 낮, 토론 5분.`); }
function startVote(G) { G.phase = 'vote'; G.subs = {}; G.deadline = Date.now() + VOTE_MS; publog(G, '— 검사실 투표를 시작합니다.'); }

// 과일 케이크: 첫 밤에 고른 능력을 그 밤 판정 전에 바로 적용. 고르지 않았으면 무작위로 정해 줌.
function setCopy(G, s, pick) {
  const rnd = !pick; if (rnd) pick = G.copyOpts[Math.floor(Math.random() * G.copyOpts.length)];
  s.copy = pick; if (pick === 'crepe') s.layers = 1; if (pick === 'display') s.heals = 2;
  plog(G, s, `${CAKES[pick].name}의 능력을 복사했습니다${rnd ? ' (고르지 않아 무작위로 정해짐)' : ''}.`);
}
function resolveNight(G) {
  const k = G.day, alive = G.seats.filter(s => s.alive);
  const ok = t => { const v = G.seats.find(s => s.n === t); return v && v.alive ? v : null; };
  const tg = {}; const mark = (a, t) => { (tg[t] = tg[t] || new Set()).add(a); };
  const prot = new Set(), forks = [], obs = [], checks = [], green = [], eyes = []; let sil = 0;
  for (const s of alive) {
    const a = G.subs[s.pid] || {}; const t = +a.t || 0;
    if (s.role === 'fork') {
      if (s.restNow) { plog(G, s, '포만감에 이번 밤은 쉬었습니다.'); continue; }
      if (ok(t) && t !== s.n && t !== s.partner) { forks.push([s, t]); mark(s.n, t); } else plog(G, s, '아무도 지목하지 않았습니다.');
    } else if (s.role === 'cake') {
      if (s.type === 'fruit' && !s.copy && k === 1) setCopy(G, s, G.copyOpts.includes(a.copy) ? a.copy : null);
      let ot = ok(t) ? t : 0;
      if (s.type === 'display' && ot) {
        if (ot === s.lastProt || (ot === s.n && s.selfLeft <= 0)) ot = 0;
        else { prot.add(ot); if (ot === s.n) s.selfLeft--; }
        s.lastProt = ot || null;
      } else if (s.type === 'display') s.lastProt = null;
      if (s.copy === 'display') {
        if (a.heal && ot && s.heals > 0 && ot !== s.lastProt) { prot.add(ot); s.heals--; s.lastProt = ot; } else s.lastProt = null;
      }
      if (ot) { mark(s.n, ot); obs.push([s, ot]); }
      if (has(s, 'green') && !s.used.green && a.green && ot) { s.used.green = 1; green.push([s, ot]); }
      if (has(s, 'carrot') && !s.used.carrot && a.carrot && ot === s.n) { s.used.carrot = 1; eyes.push(s); }
      if (has(s, 'choco') && !s.used.choco && ok(+a.sil)) { s.used.choco = 1; sil = +a.sil; mark(s.n, sil); plog(G, s, `${sil}번의 입을 막았습니다.`); }
    } else {
      if (!s.used.check && ok(t) && t !== s.n) { checks.push([s, t]); mark(s.n, t); }
    }
  }
  const died = [], ate = new Set(); let bday = false;
  const kill = v => { if (v.alive) { v.alive = false; died.push(v.n); } };
  for (const [f, t] of forks) {
    const v = seat(G, t);
    if (v.role === 'fork') {
      if (v.acq || f.acq) { kill(v); kill(f); plog(G, f, `${t}번도 포크였습니다… 둘 다 쓰러졌습니다.`); }
      else plog(G, f, `${t}번에게서는 아무 맛도 나지 않았습니다.`);
      continue;
    }
    if (prot.has(t)) { plog(G, f, `${t}번에게서는 아무 맛도 나지 않았습니다.`); continue; }
    if (v.role === 'cake') {
      ate.add(f.n); plog(G, f, `${t}번은 케이크! 달콤한 맛을 느꼈습니다.`);
      if (!v.alive) continue;
      if (v.layers > 0) { v.layers--; continue; }
      kill(v);
      if (has(v, 'choco')) { f.restNext = true; plog(G, f, '초코 케이크였습니다. 배가 불러 다음 밤은 쉽니다.'); }
      if (has(v, 'birthday')) bday = true;
    } else {
      plog(G, f, `${t}번에게서는 아무 맛도 나지 않았습니다.`);
      if (!v.alive) continue;
      v.hits++; if (v.hits >= 2) kill(v); else plog(G, v, '밤사이 무언가에 긁혔지만 버텼습니다. 다음엔 위험합니다.');
    }
  }
  for (const s of G.seats.filter(s => s.role === 'fork' && s.alive)) {
    if (s.restNow) { s.restNow = false; }
    else { s.hunger = ate.has(s.n) ? 0 : s.hunger + 1; if (s.hunger >= s.limit) { kill(s); plog(G, s, '굶주림을 이기지 못했습니다.'); } }
    if (s.restNext) { s.restNow = true; s.restNext = false; }
  }
  for (const [s, t] of obs) {
    if (!s.alive) continue;
    const w = [...(tg[t] || [])].filter(x => x !== s.n).sort((a, b) => a - b);
    plog(G, s, `${t === s.n ? '나를' : t + '번을'} 본 번호: ${w.length ? w.join(', ') + '번' : '없음'}`);
  }
  for (const s of eyes) {
    if (!s.alive) continue;
    const w = [...(tg[s.n] || [])].filter(x => x !== s.n).sort((a, b) => a - b);
    plog(G, s, '눈이 마주쳤습니다 — ' + (w.length ? w.map(n => `${n}번은 ${shortLabel(seat(G, n))}`).join(', ') : '나를 본 사람이 없습니다.'));
  }
  const ann = [];
  for (const [s, t] of green) { const w = [...(tg[t] || [])].filter(x => x !== s.n).sort((a, b) => a - b); ann.push(`녹차 케이크의 공지: ${t}번을 지목한 번호는 ${w.length ? w.join(', ') + '번' : '없습니다'}.`); }
  for (const [s, t] of checks) {
    if (!s.alive) continue;
    s.used.check = 1; const v = seat(G, t);
    if (v.role === 'fork') {
      plog(G, s, `${t}번은 포크였습니다! 당신도 포크가 되었습니다. 이제 2밤 연속 굶으면 죽습니다.`);
      s.role = 'fork'; s.acq = true; s.limit = 2; s.hunger = 0; s.restNow = false; s.restNext = false; s.bet = 'fork';
    } else if (v.role === 'cake') {
      plog(G, s, `${t}번은 케이크입니다.`);
      if (v.type === 'birthday') ann.push(`누군가 생일 케이크를 찾아냈습니다: ${t}번은 생일 케이크입니다.`);
    } else plog(G, s, `${t}번은 일반인입니다.`);
  }
  if (died.length) publog(G, `밤사이 ${died.sort((a, b) => a - b).join(', ')}번이 사망했습니다.`); else publog(G, '지난 밤 사망자는 없습니다.');
  if (bday) {
    const fk = G.seats.filter(s => s.role === 'fork' && s.alive);
    if (fk.length) { const one = fk[Math.floor(Math.random() * fk.length)]; const others = shuffle(G.seats.filter(s => s.alive && s.role !== 'fork').map(s => s.n)).slice(0, 2); publog(G, `생일 케이크가 먹혔습니다. 힌트: 포크는 ${[one.n, ...others].sort((a, b) => a - b).join(', ')}번 중에 있습니다.`); }
    else publog(G, '생일 케이크가 먹혔습니다.');
  }
  ann.forEach(t => publog(G, t));
  if (sil && ok(sil)) { G.sil = sil; publog(G, `${sil}번은 초코 케이크 때문에 오늘 낮 토론에 참여할 수 없습니다.`); }
  if (!checkWin(G)) startDay(G);
}
function resolveVote(G) {
  const tally = {};
  for (const s of G.seats.filter(s => s.alive)) { const v = +(G.subs[s.pid] || {}).vote || 0; const t = G.seats.find(x => x.n === v); if (t && t.alive) tally[v] = (tally[v] || 0) + 1; }
  const ent = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  if (ent.length) publog(G, '투표: ' + ent.map(([n, c]) => `${n}번 ${c}표`).join(', '));
  if (!ent.length || (ent[1] && ent[1][1] === ent[0][1])) publog(G, '표가 갈려 오늘은 검사하지 않습니다.');
  else {
    const v = seat(G, +ent[0][0]); let shown;
    if (v.role === 'fork') shown = '포크';
    else if (v.type === 'green' && !v.used.fake) { v.used.fake = 1; shown = '일반인'; }
    else shown = v.role === 'cake' ? '케이크' : '일반인';
    if (v.role === 'fork') { v.alive = false; v.jail = true; publog(G, `검사 결과 ${v.n}번은 포크입니다! 체포되었습니다.`); }
    else publog(G, `검사 결과 ${v.n}번은 ${shown}입니다. 풀려납니다.`);
  }
  if (!checkWin(G)) startNight(G, G.day + 1);
}
function checkWin(G) {
  const cakes = G.seats.some(s => s.role === 'cake' && s.alive), forks = G.seats.some(s => s.role === 'fork' && s.alive);
  const w = !cakes ? 'fork' : !forks ? 'cake' : null;
  if (!w) return false;
  G.phase = 'end'; G.win = w; G.deadline = 0;
  publog(G, w === 'fork' ? '모든 케이크가 사라졌습니다. 포크 팀 승리!' : '모든 포크가 사라졌습니다. 케이크 팀 승리!');
  return true;
}
function advance(G) {
  if (G.phase === 'night') resolveNight(G);
  else if (G.phase === 'day') startVote(G);
  else if (G.phase === 'vote') resolveVote(G);
  else return false;
  return true;
}
function abort(G) { G.phase = 'end'; G.win = 'none'; G.deadline = 0; publog(G, '게임이 중단되었습니다.'); }
// 살아 있는 모두가 이번 단계에 제출했는지 (낮에는 '토론 끝내기' 찬성)
function allIn(G) { if (!G.seats || !['night', 'day', 'vote'].includes(G.phase)) return false; const a = G.seats.filter(s => s.alive); return a.length > 0 && a.every(s => G.subs[s.pid]); }
// 제출 받기: 맞는 단계의 살아 있는 플레이어만
function submit(G, pid, o) {
  if (!G.seats || !o || o.ph !== phId(G)) return false;
  const s = G.seats.find(x => x.pid === pid); if (!s || !s.alive) return false;
  if (G.phase === 'day') { if (!o.skip) return false; G.subs[pid] = { skip: true }; return true; }
  if (G.phase !== 'night' && G.phase !== 'vote') return false;
  G.subs[pid] = o; return true;
}

function pubState(G) {
  const alive = (G.seats || []).filter(s => s.alive);
  const o = { g: G.gid, phase: G.phase, ph: phId(G), day: G.day, left: G.deadline ? Math.max(0, G.deadline - Date.now()) : 0,
    seats: (G.seats || []).map(s => ({ n: s.n, nick: s.nick, pid: s.pid, st: s.jail ? 'jail' : s.alive ? 'alive' : 'dead' })),
    sil: G.sil || 0, cnt: G.cnt || null, sub: [alive.filter(s => G.subs[s.pid]).length, alive.length], win: G.win || null,
    rev: G.phase === 'end' && G.seats ? G.seats.map(s => [s.n, fullLabel(s), team(s)]) : null, log: G.log.slice(-16) };
  while (bytes(o) > 3700 && o.log.length > 2) o.log.shift();
  return o;
}
function privState(G, s) {
  const o = { g: G.gid, n: s.n, role: s.role, type: s.type, acq: s.acq, bet: s.bet, partner: s.partner, carrot: s.role === 'cake' ? G.carrot : 0, alive: s.alive,
    i: { hunger: s.hunger, limit: s.limit, rest: s.restNow, selfLeft: s.selfLeft, lastProt: s.lastProt, heals: s.heals, used: s.used, copy: s.copy, opts: s.type === 'fruit' ? G.copyOpts : null },
    log: s.plog.slice(-20) };
  while (bytes(o) > 2600 && o.log.length > 2) o.log.shift();
  return o;
}

const api = { CAKES, TYPES, ROLE_TEXT, NIGHT_MS, DAY_MS, VOTE_MS, rid, shuffle, phId, lobby, suggestTypes, forkCount, start, advance, abort, allIn, submit, resolveNight, resolveVote, pubState, privState, fullLabel };
if (typeof module === 'object' && module.exports) module.exports = api; else root.FCEngine = api;
})(typeof self !== 'undefined' ? self : this);
