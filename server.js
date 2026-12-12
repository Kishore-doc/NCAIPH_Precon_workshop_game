'use strict';
/*
 * The Manuscript Expedition - live pre/post-test game server.
 * Zero dependencies: Node 18+ only.  Run:  node server.js
 *
 *   Phones      http://<this-computer>:3000/            (players join here)
 *   Projector   http://localhost:3000/host?key=<KEY>    (screen + host controls)
 *
 * Real-time = Server-Sent Events (server -> browser) + small POST calls (browser -> server).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ------------------------------------------------------------------ question bank */
const BANK = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
const Z = BANK.zones;
const zIdx = Object.fromEntries(Z.map((z, i) => [z.id, i]));
const Q = BANK.questions.slice().sort((a, b) => zIdx[a.zone] - zIdx[b.zone]); // stable: keeps file order inside a zone
Q.forEach((q) => {
  if (!(q.zone in zIdx)) throw new Error('Unknown zone in ' + q.id);
  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) throw new Error('Options must be 2-4 in ' + q.id);
  if (!(q.answer >= 0 && q.answer < q.options.length)) throw new Error('Bad answer index in ' + q.id);
  q.weight = Math.max(1, Math.min(3, q.weight | 0 || 1));
  q.time = Math.max(8, q.time | 0 || 25);
});
const qZone = (q) => zIdx[q.zone];
const MAXW = Q.reduce((a, q) => a + q.weight, 0);
const BASE = (BANK.scoring && BANK.scoring.basePerWeight) || 100;
const SPEED = (BANK.scoring && BANK.scoring.speedBonusMaxFraction) || 0.5;
const MAXALT = 8000;
const TEAMS = Object.fromEntries((BANK.teams || []).map((t) => [t.id, t]));
const ZINFO = Z.map((z, i) => ({
  id: z.id, name: z.name, short: z.short, emoji: z.emoji, session: z.session, story: z.story, idx: i, n: Z.length,
  nq: Q.filter((q) => qZone(q) === i).length,
  qStart: Q.findIndex((q) => qZone(q) === i),
}));

/* ------------------------------------------------------------------ host key */
let HOST_KEY = process.env.HOST_KEY;
const keyFile = path.join(DATA_DIR, 'hostkey.txt');
if (!HOST_KEY) { try { HOST_KEY = fs.readFileSync(keyFile, 'utf8').trim(); } catch (e) { /* none yet */ } }
if (!HOST_KEY) { HOST_KEY = crypto.randomBytes(4).toString('hex'); fs.writeFileSync(keyFile, HOST_KEY); }

/* ------------------------------------------------------------------ state */
const STATE_FILE = path.join(DATA_DIR, 'state.json');
function fresh() {
  return {
    v: 1, round: 'pre', stage: 'lobby', qi: -1, openedAt: 0, deadline: 0, closedAt: 0,
    settings: {
      reveal: { pre: false, post: true },
      instant: { pre: false, post: true },
      liveBoard: { pre: false, post: true },
      speedBonus: true, teams: true, joinLocked: false, autoClose: true, joinUrl: '',
    },
    rounds: { pre: { startedAt: null, finishedAt: null }, post: { startedAt: null, finishedAt: null } },
    players: {},
  };
}
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const f = fresh();
    return Object.assign(f, s, { settings: Object.assign(f.settings, s.settings || {}, { instant: Object.assign({}, f.settings.instant, (s.settings || {}).instant || {}) }) });
  } catch (e) { return fresh(); }
}
let S = loadState();
let saveT = null;
function save() {
  if (saveT) return;
  saveT = setTimeout(() => {
    saveT = null;
    const tmp = STATE_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(S), (err) => { if (!err) fs.rename(tmp, STATE_FILE, () => {}); });
  }, 400);
}

/* ------------------------------------------------------------------ helpers */
const rid = (n = 8) => crypto.randomBytes(n).toString('hex');
function hash(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const orderCache = {};
/** display position -> original option index. Round 1 keeps file order; round 2 shuffles so position can't be memorised. */
function orderFor(q, round) {
  const k = q.id + round;
  if (orderCache[k]) return orderCache[k];
  const n = q.options.length;
  let a = [...Array(n).keys()];
  if (round !== 'pre') {
    const r = mulberry(hash(q.id + 'post'));
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    let tries = 0;
    while ((a.indexOf(q.answer) === q.answer || a.every((v, i) => v === i)) && tries++ < n) a = a.slice(1).concat(a[0]);
  }
  return (orderCache[k] = a);
}
const LET = 'ABCD';
function cleanName(s) {
  return String(s || '').normalize('NFKC').replace(/[\u0000-\u001f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}
function lanUrls() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) for (const i of ifs[name] || []) {
    if (i.family === 'IPv4' && !i.internal) out.push('http://' + i.address + ':' + PORT + '/');
  }
  return out;
}
const zoneOfIdx = (i) => qZone(Q[i]);
const connCount = new Map();
const conns = new Set();
const isConnected = (p) => p.bot || (connCount.get(p.id) || 0) > 0;
const playersArr = () => Object.values(S.players);
function answeredN(p, round) { const A = p.answers[round]; if (!A) return 0; let n = 0; for (const k in A) if (A[k].c != null) n++; return n; }
function scoreOf(p, round) {
  const A = p.answers[round] || {};
  let pts = 0, w = 0, answered = 0, nok = 0, msSum = 0;
  const zs = Z.map(() => ({ w: 0, max: 0 }));
  for (const q of Q) {
    const zi = qZone(q); zs[zi].max += q.weight;
    const a = A[q.id];
    if (!a) continue;
    if (a.c != null) answered++;
    if (a.ok) { w += q.weight; nok++; zs[zi].w += q.weight; msSum += a.ms || 0; }
    pts += a.pts || 0;
  }
  return { pts, w, answered, nok, avgMs: nok ? msSum / nok : null, pct: MAXW ? (100 * w) / MAXW : 0, zones: zs.map((z, i) => ({ idx: i, pct: z.max ? (100 * z.w) / z.max : 0 })) };
}
function participants(round, ctx) {
  const k = 'parts' + round;
  if (!ctx[k]) ctx[k] = playersArr().filter((p) => answeredN(p, round) > 0);
  return ctx[k];
}
function ranked(round, ctx) {
  const k = 'rk' + round;
  if (!ctx[k]) {
    const rk = participants(round, ctx).map((p) => ({ p, s: scoreOf(p, round) })).sort((a, b) => b.s.pts - a.s.pts || a.p.name.localeCompare(b.p.name));
    rk.forEach((r, i) => { r.rank = i > 0 && r.s.pts === rk[i - 1].s.pts ? rk[i - 1].rank : i + 1; });
    ctx[k] = rk; ctx['rm' + round] = new Map(rk.map((r) => [r.p.id, r]));
  }
  return ctx[k];
}
function gains(ctx) {
  if (ctx.gains) return ctx.gains;
  const out = [];
  for (const p of playersArr()) {
    if (answeredN(p, 'pre') > 0 && answeredN(p, 'post') > 0) {
      const a = scoreOf(p, 'pre'), b = scoreOf(p, 'post');
      out.push({ p, pre: a.pct, post: b.pct, gain: b.pct - a.pct, hake: a.pct < 100 ? (b.pct - a.pct) / (100 - a.pct) : null });
    }
  }
  out.sort((x, y) => y.gain - x.gain);
  return (ctx.gains = out);
}
function fastest(ctx) {
  if (ctx.ff !== undefined) return ctx.ff;
  let best = null, bm = Infinity;
  for (const r of ranked(S.round, ctx)) if (r.s.nok >= Math.ceil(0.7 * Q.length) && r.s.avgMs != null && r.s.avgMs < bm) { bm = r.s.avgMs; best = r.p; }
  return (ctx.ff = best);
}
function badgesFor(p, s, ctx) {
  const b = [];
  if (S.round === 'pre') b.push({ e: '⛺', t: 'Base Camp reached' });
  Z.forEach((z, i) => { if (s.zones[i].pct >= 99.9) b.push({ e: z.emoji, t: z.short + ' master' }); });
  if (s.pct >= 90) b.push({ e: '🎯', t: 'Sharpshooter' });
  if (S.round === 'post') {
    if (s.pct >= 80) b.push({ e: '🏔️', t: 'Summit climber' });
    const g = gains(ctx); const i = g.findIndex((x) => x.p === p);
    if (i > -1 && i < 3 && g[i].gain > 0) b.push({ e: '🚀', t: 'Most improved' });
  }
  if (fastest(ctx) === p) b.push({ e: '⚡', t: 'Fastest finger' });
  return b;
}
function closedUpTo() {
  if (S.stage === 'final') return Q.length - 1;
  if (S.stage === 'result') return S.qi;
  if (S.stage === 'question' || S.stage === 'story') return S.qi - 1;
  return -1;
}
function partyData(round, ctx, upTo) {
  const ps = participants(round, ctx);
  let w = 0, xp = 0;
  ps.forEach((p) => { const s = scoreOf(p, round); w += s.w; xp += s.pts; });
  const zs = Z.map((z, i) => ({ idx: i, closed: 0, nq: ZINFO[i].nq, _t: 0, _o: 0, pct: null, done: false }));
  for (let i = 0; i <= upTo && i < Q.length; i++) {
    const q = Q[i], zi = qZone(q);
    let ok = 0;
    ps.forEach((p) => { const a = (p.answers[round] || {})[q.id]; if (a && a.ok) ok++; });
    zs[zi].closed++; zs[zi]._t += q.weight * ps.length; zs[zi]._o += q.weight * ok;
  }
  zs.forEach((z) => { z.pct = z._t ? (100 * z._o) / z._t : null; z.done = z.closed >= z.nq; delete z._t; delete z._o; });
  return { n: ps.length, xp, alt: ps.length ? (MAXALT * w) / (ps.length * MAXW) : 0, maxAlt: MAXALT, zones: zs };
}
function teamBoard(round, ctx) {
  if (!S.settings.teams) return [];
  const agg = {};
  ranked(round, ctx).forEach((r) => {
    const t = r.p.team; if (!t || !TEAMS[t]) return;
    const a = (agg[t] = agg[t] || { id: t, n: 0, pts: 0, pct: 0 });
    a.n++; a.pts += r.s.pts; a.pct += r.s.pct;
  });
  return Object.values(agg).map((a) => ({ id: a.id, name: TEAMS[a.id].name, emoji: TEAMS[a.id].emoji, color: TEAMS[a.id].color, n: a.n, avgPts: Math.round(a.pts / a.n), avgPct: a.pct / a.n })).sort((x, y) => y.avgPts - x.avgPts);
}
function boardRows(round, ctx, n) {
  return ranked(round, ctx).slice(0, n).map((r) => ({ name: r.p.name, team: r.p.team, pts: r.s.pts, rank: r.rank, bot: !!r.p.bot }));
}
function qPublic(q) {
  const order = orderFor(q, S.round);
  return {
    id: q.id, idx: S.qi, n: Q.length, zone: qZone(q), weight: q.weight, time: q.time, text: q.text,
    options: order.map((i) => q.options[i]), openedAt: S.openedAt, deadline: S.deadline,
  };
}
function answeredCount(q) { let n = 0; for (const p of playersArr()) { const a = (p.answers[S.round] || {})[q.id]; if (a && a.c != null) n++; } return n; }
function eligibleCount() { return playersArr().filter(isConnected).length; }
function resultData(q) {
  const order = orderFor(q, S.round);
  const dist = Array(order.length).fill(0);
  let ans = 0, ok = 0;
  for (const p of playersArr()) {
    const a = (p.answers[S.round] || {})[q.id];
    if (a && a.c != null) { ans++; dist[a.d]++; if (a.ok) ok++; }
  }
  const reveal = revealOn(S.round);
  const out = { reveal, answered: ans, pctCorrect: ans ? (100 * ok) / ans : 0 };
  if (reveal) { out.dist = dist; out.correct = order.indexOf(q.answer); out.explain = q.explain; out.ref = q.ref; out.ok = ok; }
  return out;
}
function instantOn(r) { return !!(S.settings.instant || {})[r]; }
function revealOn(r) { return !!S.settings.reveal[r] || instantOn(r); }
function settingsPublic() {
  const s = S.settings;
  return { reveal: s.reveal, instant: s.instant, liveBoard: s.liveBoard, speedBonus: s.speedBonus, teams: s.teams, joinLocked: s.joinLocked, autoClose: s.autoClose, joinUrl: s.joinUrl };
}
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
function joinUrl() { return S.settings.joinUrl || (PUBLIC_URL && PUBLIC_URL + '/') || lanUrls()[0] || ('http://localhost:' + PORT + '/'); }

function buildScreen(ctx, host) {
  const round = S.round;
  const q = Q[S.qi];
  const showQ = q && (S.stage === 'question' || S.stage === 'result');
  const upTo = closedUpTo();
  const out = {
    now: Date.now(), host, round, roundInfo: BANK.rounds[round], title: BANK.title, subtitle: BANK.subtitle, attribution: BANK.attribution,
    stage: S.stage, qi: S.qi, nq: Q.length, zones: ZINFO, weights: BANK.weights, maxW: MAXW,
    zone: q ? ZINFO[qZone(q)] : null, q: showQ ? qPublic(q) : null,
    counts: {
      players: playersArr().length, connected: playersArr().filter(isConnected).length,
      answered: showQ ? answeredCount(q) : 0, eligible: eligibleCount(),
    },
    party: partyData(round, ctx, upTo), settings: settingsPublic(), joinUrl: joinUrl(),
    teamsInfo: S.settings.teams ? BANK.teams : [], roundsDone: { pre: !!S.rounds.pre.finishedAt, post: !!S.rounds.post.finishedAt },
  };
  if (S.stage === 'result' && q) out.result = resultData(q);
  if (round === 'post') { const pp = partyData('pre', ctx, Q.length - 1); out.preAlt = pp.n ? pp.alt : null; out.prePct = pp.n ? (100 * pp.alt) / MAXALT : null; }
  const live = S.settings.liveBoard[round];
  if ((S.stage === 'result' && live) || S.stage === 'final') { out.board = boardRows(round, ctx, S.stage === 'final' ? 10 : 6); out.teams = teamBoard(round, ctx); }
  if (S.stage === 'lobby') out.names = playersArr().slice(-160).map((p) => ({ name: p.name, team: p.team, back: answeredN(p, 'pre') > 0 }));
  if (S.stage === 'final') {
    const rk = ranked(round, ctx), n = rk.length;
    const meanPct = n ? rk.reduce((a, r) => a + r.s.pct, 0) / n : 0;
    out.final = {
      n, meanPct, altitude: (MAXALT * meanPct) / 100,
      zones: Z.map((z, i) => ({ idx: i, pct: n ? rk.reduce((a, r) => a + r.s.zones[i].pct, 0) / n : 0 })),
    };
    if (round === 'post') {
      const g = gains(ctx), m = g.length;
      const mp = m ? g.reduce((a, x) => a + x.pre, 0) / m : 0, mq = m ? g.reduce((a, x) => a + x.post, 0) / m : 0;
      out.final.pairs = { n: m, meanPre: mp, meanPost: mq, gain: mq - mp, hake: mp < 100 ? (mq - mp) / (100 - mp) : null };
      out.final.gainers = g.filter((x) => x.gain > 0).slice(0, 5).map((x) => ({ name: x.p.name, team: x.p.team, gain: x.gain }));
      const zp = Z.map((z, i) => { const a = g.map((x) => scoreOf(x.p, 'pre').zones[i].pct), b = g.map((x) => scoreOf(x.p, 'post').zones[i].pct); return { idx: i, pre: m ? a.reduce((s, v) => s + v, 0) / m : 0, post: m ? b.reduce((s, v) => s + v, 0) / m : 0 }; });
      out.final.zonePairs = zp;
    }
  }
  if (host) { out.candidates = lanUrls(); out.hostCounts = { bots: playersArr().filter((p) => p.bot).length }; }
  return out;
}

function playerFinal(p, ctx) {
  const s = scoreOf(p, S.round);
  ranked(S.round, ctx);
  const r = ctx['rm' + S.round] && ctx['rm' + S.round].get(p.id);
  const out = {
    pct: s.pct, w: s.w, max: MAXW, altitude: (MAXALT * s.pct) / 100, pts: s.pts, rank: r ? r.rank : null, of: ranked(S.round, ctx).length,
    zones: s.zones, badges: badgesFor(p, s, ctx), answered: s.answered,
  };
  if (S.round === 'post' && answeredN(p, 'pre') > 0) {
    const a = scoreOf(p, 'pre');
    out.pre = { pct: a.pct, altitude: (MAXALT * a.pct) / 100, zones: a.zones };
    out.gain = s.pct - a.pct; out.hake = a.pct < 100 ? (s.pct - a.pct) / (100 - a.pct) : null;
  }
  return out;
}
function buildPlayer(p, ctx) {
  const round = S.round;
  const q = Q[S.qi];
  const showQ = q && (S.stage === 'question' || S.stage === 'result');
  const a = showQ ? (p.answers[round] || {})[q.id] : null;
  const out = {
    now: Date.now(), round, roundInfo: BANK.rounds[round], title: BANK.title, stage: S.stage, qi: S.qi, nq: Q.length,
    zone: q ? ZINFO[qZone(q)] : null, zones: ZINFO, q: showQ ? qPublic(q) : null,
    me: { name: p.name, team: p.team && TEAMS[p.team] ? TEAMS[p.team] : null, played: { pre: answeredN(p, 'pre'), post: answeredN(p, 'post') } },
    answered: a && a.c != null ? a.d : null, counts: { players: playersArr().length },
    weights: BANK.weights, roundsDone: { pre: !!S.rounds.pre.finishedAt, post: !!S.rounds.post.finishedAt },
  };
  if (S.stage === 'question' && q && a && a.c != null && instantOn(round)) {
    out.feedback = { ok: !!a.ok, pts: a.pts || 0, correct: orderFor(q, round).indexOf(q.answer), explain: q.explain, ref: q.ref };
  }
  if (S.stage === 'result' && q) {
    const reveal = revealOn(round);
    out.result = { reveal, answered: !!(a && a.c != null) };
    if (reveal) {
      const order = orderFor(q, round);
      const rk = ranked(round, ctx), me = ctx['rm' + round] && ctx['rm' + round].get(p.id);
      let streak = 0;
      for (let i = S.qi; i >= 0; i--) { const x = (p.answers[round] || {})[Q[i].id]; if (x && x.ok) streak++; else break; }
      Object.assign(out.result, {
        ok: !!(a && a.ok), pts: a ? a.pts : 0, correct: order.indexOf(q.answer), explain: q.explain, ref: q.ref,
        rank: me ? me.rank : null, of: rk.length, total: me ? me.s.pts : 0, streak,
      });
    }
  }
  if (S.stage === 'final') out.final = playerFinal(p, ctx);
  return out;
}

/* ------------------------------------------------------------------ push */
function send(c, evt, obj) { try { c.res.write('event: ' + evt + '\ndata: ' + JSON.stringify(obj) + '\n\n'); } catch (e) { /* closed */ } }
function pushAll() {
  const ctx = {};
  for (const c of conns) {
    if (c.role === 'screen') send(c, 'state', buildScreen(ctx, c.host));
    else { const p = S.players[c.pid]; if (p) send(c, 'state', buildPlayer(p, ctx)); }
  }
}
function pushScreens() { const ctx = {}; for (const c of conns) if (c.role === 'screen') send(c, 'state', buildScreen(ctx, c.host)); }
function pushPlayer(pid) { const ctx = {}; const p = S.players[pid]; if (!p) return; for (const c of conns) if (c.role === 'player' && c.pid === pid) send(c, 'state', buildPlayer(p, ctx)); }
let screenT = null;
function pushScreensSoon() { if (screenT) return; screenT = setTimeout(() => { screenT = null; pushScreens(); }, 250); }

/* ------------------------------------------------------------------ game flow */
let qTimer = null;
const botTimers = [];
function clearBotTimers() { while (botTimers.length) clearTimeout(botTimers.pop()); }
function setStage(st) { S.stage = st; pushAll(); save(); }
function armTimer() {
  clearTimeout(qTimer);
  if (S.stage !== 'question') return;
  qTimer = setTimeout(closeQuestion, Math.max(0, S.deadline - Date.now()) + 60);
}
function startQuestion() {
  const q = Q[S.qi];
  S.stage = 'question'; S.openedAt = Date.now(); S.deadline = S.openedAt + q.time * 1000;
  armTimer(); scheduleBots(); pushAll(); save();
}
function closeQuestion() {
  if (S.stage !== 'question') return;
  clearTimeout(qTimer); clearBotTimers();
  const q = Q[S.qi];
  for (const p of playersArr()) {
    const A = (p.answers[S.round] = p.answers[S.round] || {});
    if (!A[q.id] && (isConnected(p) || answeredN(p, S.round) > 0)) A[q.id] = { c: null, ok: false, ms: null, pts: 0, d: null, at: Date.now() };
  }
  S.closedAt = Date.now();
  setStage('result');
}
function advance() {
  switch (S.stage) {
    case 'lobby':
      if (S.qi < 0) { S.qi = 0; S.rounds[S.round].startedAt = S.rounds[S.round].startedAt || Date.now(); }
      return setStage('story');
    case 'story': return startQuestion();
    case 'question': return closeQuestion();
    case 'result':
      if (S.qi + 1 >= Q.length) { S.rounds[S.round].finishedAt = Date.now(); return setStage('final'); }
      S.qi++;
      return zoneOfIdx(S.qi) !== zoneOfIdx(S.qi - 1) ? setStage('story') : startQuestion();
    case 'final':
      if (S.round === 'pre') { S.round = 'post'; S.qi = -1; return setStage('lobby'); }
      return undefined;
    default: return undefined;
  }
}
function recordAnswer(p, disp, t) {
  const q = Q[S.qi];
  if (!q || S.stage !== 'question') return { err: 'closed' };
  if (t > S.deadline + 900) return { err: 'late' };
  const A = (p.answers[S.round] = p.answers[S.round] || {});
  if (A[q.id] && A[q.id].c != null) return { err: 'dup' };
  const order = orderFor(q, S.round);
  if (!(Number.isInteger(disp) && disp >= 0 && disp < order.length)) return { err: 'bad' };
  const c = order[disp], ok = c === q.answer, limit = Math.max(1, S.deadline - S.openedAt);
  const ms = Math.max(0, Math.min(limit, t - S.openedAt));
  let pts = 0;
  if (ok) { pts = BASE * q.weight; if (S.settings.speedBonus) pts += Math.round(BASE * q.weight * SPEED * (1 - ms / limit)); }
  A[q.id] = { c, d: disp, ok, ms, pts, at: t };
  return { ok: true };
}
function onAnswered(p) {
  save();
  if (!p.bot) pushPlayer(p.id);
  pushScreensSoon();
  const q = Q[S.qi];
  const el = eligibleCount();
  if (S.settings.autoClose && el > 0 && answeredCount(q) >= el) {
    setTimeout(() => { if (S.stage === 'question' && Q[S.qi] === q) closeQuestion(); }, 900);
  }
}

/* ------------------------------------------------------------------ rehearsal bots */
const ADJ = ['Bold', 'Steady', 'Curious', 'Rapid', 'Calm', 'Sharp', 'Lucky', 'Brave', 'Quiet', 'Keen', 'Wise', 'Swift', 'Merry', 'Nimble'];
const NOUN = ['Cohort', 'Odds', 'Variable', 'Quartile', 'Abstract', 'Protocol', 'Median', 'Trial', 'Marker', 'Hazard', 'Sample', 'Outlier', 'Pilot', 'Panel', 'Bias', 'Lancet'];
function addBots(n) {
  let made = 0, guard = 0;
  const tids = Object.keys(TEAMS);
  while (made < n && guard++ < 2000) {
    const name = ADJ[Math.floor(Math.random() * ADJ.length)] + ' ' + NOUN[Math.floor(Math.random() * NOUN.length)];
    const key = name.toLowerCase();
    if (playersArr().some((p) => p.key === key)) continue;
    const id = 'b' + rid(4);
    S.players[id] = {
      id, name, key, token: rid(8), bot: true, skill: 0.3 + Math.random() * 0.55, joinedAt: Date.now(),
      team: S.settings.teams && tids.length ? tids[Math.floor(Math.random() * tids.length)] : null, answers: { pre: {}, post: {} },
    };
    made++;
  }
  save(); pushAll();
}
function scheduleBots() {
  clearBotTimers();
  const q = Q[S.qi];
  const order = orderFor(q, S.round), corr = order.indexOf(q.answer);
  const limit = S.deadline - Date.now();
  for (const p of playersArr()) {
    if (!p.bot || Math.random() < 0.05) continue;
    const delay = 600 + Math.random() * Math.max(400, limit * 0.8 - 600);
    botTimers.push(setTimeout(() => {
      if (S.stage !== 'question' || Q[S.qi] !== q) return;
      const base = S.round === 'pre' ? 0.42 : 0.76;
      const pc = Math.min(0.97, Math.max(0.1, base + (p.skill - 0.6) * 0.6 - (q.weight - 2) * 0.07));
      let d = corr;
      if (Math.random() >= pc) { const wrong = [...order.keys()].filter((i) => i !== corr); d = wrong[Math.floor(Math.random() * wrong.length)]; }
      if (recordAnswer(p, d, Date.now()).ok) onAnswered(p);
    }, delay));
  }
}

/* ------------------------------------------------------------------ join + exports */
function join(b) {
  const name = cleanName(b.name);
  if (name.length < 2) return { err: 'Please choose a codename (2-20 characters).' };
  const key = name.toLowerCase();
  const team = S.settings.teams && TEAMS[b.team] ? b.team : null;
  let p = playersArr().find((x) => x.key === key);
  if (p) {
    if (p.bot) return { err: 'That codename is taken. Please pick another.' };
    const tokOk = b.token && b.token === p.token;
    if (!tokOk && (connCount.get(p.id) || 0) > 0) return { err: 'That codename is active on another phone. Pick another one.' };
    if (!p.team && team) p.team = team;
    save(); pushScreensSoon();
    return { pid: p.id, token: p.token, name: p.name, resumed: true };
  }
  if (S.settings.joinLocked) return { err: 'Joining is closed. Ask the host to open it.' };
  const id = 'p' + rid(5);
  p = { id, name, key, token: rid(12), team, joinedAt: Date.now(), answers: { pre: {}, post: {} } };
  S.players[id] = p;
  save(); pushScreensSoon();
  return { pid: id, token: p.token, name, resumed: false };
}
const csvCell = (v) => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const csvRow = (a) => a.map(csvCell).join(',');
const r1 = (x) => (x == null ? '' : Math.round(x * 10) / 10);
function exportPaired(demo) {
  const head = ['codename', 'team', 'answered_pre', 'answered_post', 'pre_pct', 'post_pct', 'gain_pp', 'hake_g', 'pre_weighted', 'post_weighted', 'max_weighted', 'complete_pair']
    .concat(Z.map((z) => 'pre_' + z.id + '_pct'), Z.map((z) => 'post_' + z.id + '_pct'), ['pre_points', 'post_points', 'is_demo']);
  const rows = [csvRow(head)];
  const need = Math.ceil(0.8 * Q.length);
  for (const p of playersArr()) {
    if (p.bot && !demo) continue;
    const na = answeredN(p, 'pre'), nb = answeredN(p, 'post');
    if (!na && !nb) continue;
    const a = scoreOf(p, 'pre'), b = scoreOf(p, 'post');
    const both = na > 0 && nb > 0;
    rows.push(csvRow([p.name, p.team || '', na, nb, na ? r1(a.pct) : '', nb ? r1(b.pct) : '', both ? r1(b.pct - a.pct) : '', both && a.pct < 100 ? Math.round(((b.pct - a.pct) / (100 - a.pct)) * 1000) / 1000 : '',
      na ? a.w : '', nb ? b.w : '', MAXW, na >= need && nb >= need ? 1 : 0]
      .concat(a.zones.map((z) => (na ? r1(z.pct) : '')), b.zones.map((z) => (nb ? r1(z.pct) : '')), [na ? a.pts : '', nb ? b.pts : '', p.bot ? 1 : 0])));
  }
  return rows.join('\n') + '\n';
}
function exportResponses(demo) {
  const rows = [csvRow(['round', 'codename', 'team', 'question_id', 'zone', 'weight', 'shown_order', 'chosen_display', 'chosen_original', 'correct', 'response_ms', 'points', 'answered_at', 'is_demo'])];
  for (const round of ['pre', 'post']) {
    for (const p of playersArr()) {
      if (p.bot && !demo) continue;
      const A = p.answers[round] || {};
      for (const q of Q) {
        const a = A[q.id]; if (!a) continue;
        const order = orderFor(q, round);
        rows.push(csvRow([round, p.name, p.team || '', q.id, q.zone, q.weight, order.map((i) => LET[i]).join(''), a.d == null ? '' : LET[a.d], a.c == null ? '' : LET[a.c], a.c == null ? '' : a.ok ? 1 : 0, a.ms == null ? '' : a.ms, a.pts, a.at ? new Date(a.at).toISOString() : '', p.bot ? 1 : 0]));
      }
    }
  }
  return rows.join('\n') + '\n';
}

/* ------------------------------------------------------------------ host actions */
function setPath(path_, val) {
  const bools = ['speedBonus', 'teams', 'joinLocked', 'autoClose'];
  if (path_ === 'reveal.pre' || path_ === 'reveal.post') S.settings.reveal[path_.split('.')[1]] = !!val;
  else if (path_ === 'instant.pre' || path_ === 'instant.post') { S.settings.instant = S.settings.instant || {}; S.settings.instant[path_.split('.')[1]] = !!val; }
  else if (path_ === 'liveBoard.pre' || path_ === 'liveBoard.post') S.settings.liveBoard[path_.split('.')[1]] = !!val;
  else if (bools.includes(path_)) S.settings[path_] = !!val;
  else if (path_ === 'joinUrl') { const v = String(val || '').trim().slice(0, 200); S.settings.joinUrl = /^https?:\/\//i.test(v) || v === '' ? v : ''; }
}
function hostAction(b) {
  switch (b.action) {
    case 'next': advance(); break;
    case 'close': closeQuestion(); break;
    case 'extend': if (S.stage === 'question') { S.deadline += Math.max(5, Math.min(60, b.sec | 0 || 15)) * 1000; armTimer(); pushAll(); save(); } break;
    case 'settings': Object.keys(b.set || {}).forEach((k) => setPath(k, b.set[k])); pushAll(); save(); break;
    case 'round':
      if (b.round === 'pre' || b.round === 'post') { clearTimeout(qTimer); clearBotTimers(); S.round = b.round; S.qi = -1; setStage('lobby'); }
      break;
    case 'restartRound':
      clearTimeout(qTimer); clearBotTimers();
      playersArr().forEach((p) => { p.answers[S.round] = {}; });
      S.rounds[S.round] = { startedAt: null, finishedAt: null }; S.qi = -1; setStage('lobby');
      break;
    case 'reset': {
      clearTimeout(qTimer); clearBotTimers();
      try { fs.copyFileSync(STATE_FILE, path.join(DATA_DIR, 'state-backup-' + Date.now() + '.json')); } catch (e) { /* nothing to back up */ }
      const old = S.settings; S = fresh(); S.settings = old; pushAll(); save();
      break;
    }
    case 'addBots': addBots(Math.max(1, Math.min(300, b.n | 0 || 30))); break;
    case 'clearBots':
      Object.keys(S.players).forEach((id) => { if (S.players[id].bot) delete S.players[id]; });
      pushAll(); save();
      break;
    default: return false;
  }
  return true;
}

/* ------------------------------------------------------------------ http */
function sse(req, res, u) {
  const role = u.searchParams.get('role') === 'screen' ? 'screen' : 'player';
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  let c;
  if (role === 'screen') {
    c = { res, role, host: u.searchParams.get('key') === HOST_KEY };
    conns.add(c); send(c, 'state', buildScreen({}, c.host));
  } else {
    const pid = u.searchParams.get('pid'), tok = u.searchParams.get('token');
    const p = S.players[pid];
    if (!p || p.bot || p.token !== tok) { send({ res }, 'unauth', {}); return res.end(); }
    c = { res, role, pid };
    conns.add(c); connCount.set(pid, (connCount.get(pid) || 0) + 1);
    send(c, 'state', buildPlayer(p, {})); pushScreensSoon();
  }
  const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) { /* closed */ } }, 15000);
  req.on('close', () => {
    clearInterval(ka); conns.delete(c);
    if (c.pid) { connCount.set(c.pid, Math.max(0, (connCount.get(c.pid) || 1) - 1)); pushScreensSoon(); }
  });
}
function json(res, obj, code = 200) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function sendFile(res, name, type) {
  fs.readFile(path.join(PUBLIC_DIR, name), (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(buf);
  });
}
function readBody(req, cb) {
  let s = '';
  req.on('data', (d) => { s += d; if (s.length > 20000) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(s || '{}')); } catch (e) { cb({}); } });
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  const hostOk = () => (req.headers['x-host-key'] || u.searchParams.get('key')) === HOST_KEY;
  if (req.method === 'GET') {
    if (p === '/events') return sse(req, res, u);
    if (p === '/' || p === '/play') return sendFile(res, 'play.html', 'text/html; charset=utf-8');
    if (p === '/screen' || p === '/host') return sendFile(res, 'screen.html', 'text/html; charset=utf-8');
    if (p === '/qr.js') return sendFile(res, 'qr.js', 'application/javascript; charset=utf-8');
    if (p === '/scenes.js') return sendFile(res, 'scenes.js', 'application/javascript; charset=utf-8');
    if (p === '/healthz') return json(res, { ok: true });
    if (p === '/api/public') {
      return json(res, { title: BANK.title, subtitle: BANK.subtitle, attribution: BANK.attribution, round: S.round, roundInfo: BANK.rounds[S.round], stage: S.stage, teams: S.settings.teams ? BANK.teams : [], locked: S.settings.joinLocked });
    }
    if (p.startsWith('/export/')) {
      if (!hostOk()) { res.writeHead(403); return res.end('Forbidden'); }
      const demo = u.searchParams.get('demo') === '1';
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      let body, name, type = 'text/csv; charset=utf-8';
      if (p === '/export/paired.csv') { body = exportPaired(demo); name = 'expedition-paired-' + stamp + '.csv'; }
      else if (p === '/export/responses.csv') { body = exportResponses(demo); name = 'expedition-responses-' + stamp + '.csv'; }
      else if (p === '/export/state.json') { body = JSON.stringify(S, null, 1); name = 'expedition-state-' + stamp + '.json'; type = 'application/json'; }
      else { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="' + name + '"' });
      return res.end('﻿' + body);
    }
    res.writeHead(404); return res.end('Not found');
  }
  if (req.method === 'POST') {
    return readBody(req, (b) => {
      if (p === '/api/join') return json(res, join(b));
      if (p === '/api/answer') {
        const pl = S.players[b.pid];
        if (!pl || pl.bot || pl.token !== b.token) return json(res, { err: 'auth' }, 401);
        if (!Q[S.qi] || Q[S.qi].id !== b.qid) return json(res, { err: 'closed' });
        const r = recordAnswer(pl, Number.isInteger(b.choice) ? b.choice : -1, Date.now());
        if (r.ok) onAnswered(pl);
        return json(res, r);
      }
      if (p === '/api/host') {
        if (!hostOk()) return json(res, { err: 'forbidden' }, 403);
        return json(res, { ok: hostAction(b) });
      }
      res.writeHead(404); res.end('Not found');
    });
  }
  res.writeHead(405); res.end();
});
server.keepAliveTimeout = 65000;
server.listen(PORT, '0.0.0.0', () => {
  const urls = lanUrls();
  console.log('\n  THE MANUSCRIPT EXPEDITION  -  ' + Q.length + ' questions, ' + Z.length + ' camps, total weight ' + MAXW);
  console.log('\n  Players join at :  ' + (urls.length ? urls.join('   or   ') : 'http://localhost:' + PORT + '/'));
  console.log('  Projector + host:  ' + (PUBLIC_URL || 'http://localhost:' + PORT) + '/host?key=' + HOST_KEY);
  if (PUBLIC_URL) console.log('  Public join link:  ' + PUBLIC_URL + '/');
  console.log('\n  Data is saved in:  ' + DATA_DIR + '\n');
});
// If the server was restarted mid-question, resume the clock.
if (S.stage === 'question') { if (S.deadline <= Date.now()) closeQuestion(); else armTimer(); }
process.on('SIGINT', () => { try { fs.writeFileSync(STATE_FILE, JSON.stringify(S)); } catch (e) { /* ignore */ } process.exit(0); });
