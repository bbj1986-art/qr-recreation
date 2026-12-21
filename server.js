'use strict';

/**
 * 🎮 QR 레크리에이션 — 무대 전광판 & 관객 참여
 * Real-time recreation server (Express + Socket.IO)
 *
 *  - /host  : 관리자 & 무대 전광판 (stage display + admin controls)
 *  - /play  : 관객 전용 클라이언트 (audience only, no admin controls)
 */

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 8000,
  maxHttpBufferSize: 1e6
});
const hostNsp = io.of('/host');
const playNsp = io.of('/play');

/* ───────────────────────── Static routes ───────────────────────── */

app.get('/', (req, res) => res.redirect('/host'));
app.get('/host', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/play', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/healthz', (req, res) => res.json({ ok: true, phase, game: settings.game, participants: participants.size, uptime: Math.round(process.uptime()) }));

/* ───────────────────────── Constants ───────────────────────── */

const GAMES = [
  { id: 'rowing', emoji: '🚣', name: '조정 광클 배틀', desc: '관객 광클로 100m 조정 레이스! 빠른 손가락이 이긴다' },
  { id: 'lotto', emoji: '🎲', name: '로또 추첨기', desc: '유리 믹서에서 공이 뽑혀 챔버로 상승! 번호·이름·참여자 추첨' },
  { id: 'ox', emoji: '⭕', name: 'OX 퀴즈', desc: '넌센스·역사·상식 30문항! 10초 타이머·누적 점수 OX 퀴즈' },
  { id: 'chosung', emoji: '🔤', name: '초성 퀴즈', desc: '초성을 보고 정답을 입력! 빠른 정답자가 점수를 따간다' },
  { id: 'balloon', emoji: '🎈', name: '풍선 터뜨리기', desc: '화면 가득 풍선을 터치로 터뜨려 점수를 모아라' },
  { id: 'ten', emoji: '🙈', name: '눈감고 10초', desc: '눈을 감고 10초를 세어 멈춰라! 오차가 적을수록 승리' },
  { id: 'color', emoji: '🌈', name: '색깔 눈치 게임', desc: '글자가 아닌 "색깔"을 찾아라! 틀리면 탈락' },
  { id: 'racing', emoji: '🏇', name: '경품 달리기 추첨', desc: '트랙 위 질주! 경품 당첨자를 무작위로 뽑는다' },
  { id: 'dog', emoji: '🐶', name: '강아지 부르기', desc: '가장 크게 부른 사람에게 강아지가 달려간다!' },
  { id: 'kart', emoji: '🏎️', name: '팀 카트 레이스', desc: '광클로 카트를 몰아 3랩을 완주하라!' },
  { id: 'snow', emoji: '❄️', name: '눈싸움', desc: '눈뭉치를 던져 상대 눈사람을 쓰러뜨려라!' },
  { id: 'bowling', emoji: '🎳', name: '볼링', desc: '한 프레임 승부! 스트라이크를 노려라' }
];
const GAME_IDS = new Set(GAMES.map((g) => g.id));

/**
 * Difficulty tuning.
 * Rowing: maximum speed is capped so that even machine-gun tapping takes
 * ~27–30 seconds to cover 100m (easy 30.0s / normal 28.5s / hard 27.0s).
 */
const DIFF = {
  easy: {
    label: '쉬움',
    rowMaxV: 100 / 29.5, rowBot: [6, 9],
    kartMaxV: 300 / 36, kartBot: [6, 9],
    oxSec: 15, oxPoints: 40,
    chosungSec: 30,
    colorWin: 6000, colorCount: 4, colorPoints: 20,
    dogSec: 8,
    balloonSpawnMs: 800, balloonPoints: 5,
    snowDmg: [4, 8], snowBotRate: 0.5, snowMaxMs: 100000,
    tenWin: 1500
  },
  normal: {
    label: '보통',
    rowMaxV: 100 / 27.5, rowBot: [9, 12],
    kartMaxV: 300 / 31, kartBot: [9, 12],
    oxSec: 10, oxPoints: 50,
    chosungSec: 20,
    colorWin: 4500, colorCount: 5, colorPoints: 30,
    dogSec: 6,
    balloonSpawnMs: 550, balloonPoints: 10,
    snowDmg: [6, 11], snowBotRate: 0.8, snowMaxMs: 80000,
    tenWin: 1000
  },
  hard: {
    label: '어려움',
    rowMaxV: 100 / 25.5, rowBot: [11, 14],
    kartMaxV: 300 / 27, kartBot: [11, 14],
    oxSec: 7, oxPoints: 70,
    chosungSec: 15,
    colorWin: 3000, colorCount: 6, colorPoints: 40,
    dogSec: 4,
    balloonSpawnMs: 350, balloonPoints: 15,
    snowDmg: [9, 15], snowBotRate: 1.1, snowMaxMs: 60000,
    tenWin: 600
  }
};

const COLORS = [
  { id: 'red', name: '빨강', hex: '#ef4444' },
  { id: 'blue', name: '파랑', hex: '#3b82f6' },
  { id: 'green', name: '초록', hex: '#22c55e' },
  { id: 'yellow', name: '노랑', hex: '#facc15' },
  { id: 'purple', name: '보라', hex: '#a855f7' },
  { id: 'orange', name: '주황', hex: '#f97316' }
];
const COLOR_IDS = COLORS.map((c) => c.id);

const PALETTE = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#fb7185',
  '#0d9488', '#7c3aed', '#b45309', '#be123c', '#1d4ed8', '#4d7c0f'
];

function teamColor(n) { return PALETTE[(Math.max(1, n) - 1) % PALETTE.length]; }

/* ───────────────────────── State ───────────────────────── */

const settings = {
  game: 'rowing',
  teamMode: false,
  difficulty: 'normal',
  participantCount: 12, // 2 ~ 1000
  teamCount: 4,         // 2 ~ 50
  drawMode: 'numbers',  // numbers | names | joined
  namesPool: '',
  drawCount: 6,         // lotto balls to draw (1~20)
  prizeCount: 1,        // racing winners per draw (1~10)
  danmaku: true,
  oxCategory: 'all',    // all | nonsense | history | general
  oxDifficulty: 'all',  // all | 하 | 중 | 상
  oxShuffle: false      // false = 기본 순서, true = 섞기
};

const participants = new Map(); // clientId -> { id, nickname, team, score, color, socketId, connected, joinedAt }
let phase = 'lobby';            // lobby | playing | paused | finished
let pausedAt = null;
let game = null;
let danmakuItems = [];
let danmakuSeq = 0;
const hostSockets = new Set();

/* ───────────────────────── Small helpers ───────────────────────── */

function clampInt(v, a, b) { const n = parseInt(v, 10); if (!isFinite(n)) return a; return Math.max(a, Math.min(b, n)); }
function idFrac(id) { let h = 0; for (let i = 0; i < String(id).length; i++) h = (h * 31 + String(id).charCodeAt(i)) >>> 0; return (h % 1000) / 1000; }
function round2(v) { return Math.round(v * 100) / 100; }
function now() { return Date.now(); }
function randChoice(arr) { return arr[crypto.randomInt(arr.length)]; }
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function sanitizeNick(raw) {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  if (s.length > 14) s = s.slice(0, 14);
  return s;
}
function validateClientId(raw) {
  const s = String(raw == null ? '' : raw);
  if (/^[A-Za-z0-9_-]{4,48}$/.test(s)) return s;
  return null;
}
function uniqueNickname(nick, selfId) {
  let base = nick, out = nick, n = 2;
  const taken = (cand) => {
    for (const p of participants.values()) { if (p.id !== selfId && p.nickname === cand) return true; }
    return false;
  };
  while (taken(out)) { out = (base + n).slice(0, 16); n++; }
  return out;
}
function sortedParticipants() {
  return [...participants.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
}
function teamScores() {
  const out = [];
  for (let n = 1; n <= settings.teamCount; n++) {
    let score = 0, count = 0;
    for (const p of participants.values()) { if (p.team === n) { score += p.score; count++; } }
    out.push({ team: n, name: n + '팀', score, count, color: teamColor(n) });
  }
  return out.sort((a, b) => b.score - a.score || a.team - b.team);
}
function pickTeam() {
  const counts = new Array(settings.teamCount + 1).fill(0);
  for (const p of participants.values()) { if (p.team >= 1 && p.team <= settings.teamCount) counts[p.team]++; }
  let best = 1;
  for (let n = 2; n <= settings.teamCount; n++) { if (counts[n] < counts[best]) best = n; }
  return best;
}
function ensureTeams() {
  if (!settings.teamMode) return;
  for (const p of participants.values()) {
    if (!(Number.isInteger(p.team) && p.team >= 1 && p.team <= settings.teamCount)) p.team = pickTeam();
  }
}
function reassignTeams() {
  if (!settings.teamMode) { for (const p of participants.values()) p.team = null; return; }
  for (const p of participants.values()) { if (!(Number.isInteger(p.team) && p.team >= 1 && p.team <= settings.teamCount)) p.team = pickTeam(); }
}
function addScore(id, pts) {
  const p = participants.get(id);
  if (p && pts) p.score += pts;
}
function awardEntity(entity, pts) {
  if (!entity || !pts || pts <= 0) return;
  if (entity.isTeam) {
    for (const p of participants.values()) { if (p.team === entity.team) p.score += pts; }
  } else if (!entity.isBot) {
    addScore(entity.id, pts);
  }
}

/** Individual: all joined participants (+ AI bots up to participantCount, capped). Team: one entity per team. */
function buildRaceEntities(capBots) {
  const list = [];
  if (settings.teamMode) {
    for (let n = 1; n <= settings.teamCount; n++) {
      list.push({ id: 'team-' + n, team: n, name: n + '팀', color: teamColor(n), isTeam: true, isBot: false });
    }
    return list;
  }
  for (const p of sortedParticipants()) {
    list.push({ id: p.id, name: p.nickname, color: p.color, isTeam: false, isBot: false, team: null });
  }
  const cap = capBots || 10;
  const target = Math.min(Math.max(2, settings.participantCount), list.length + cap);
  let i = 0;
  while (list.length < target) {
    i++;
    list.push({
      id: 'bot-' + i + '-' + Math.floor(Math.random() * 1e6).toString(36),
      name: '🤖 AI ' + i,
      color: PALETTE[(i * 3 + 5) % PALETTE.length],
      isTeam: false, isBot: true, team: null
    });
  }
  return list;
}

function buildDrawPool() {
  const mode = settings.drawMode;
  if (mode === 'joined') {
    const list = sortedParticipants().map((p) => p.nickname);
    if (list.length > 0) return { pool: list.map((nm, i) => ({ id: 'j-' + i, label: nm })), note: null };
    return numbersPool('참여 중인 관객이 없어 번호 추첨으로 대체합니다.');
  }
  if (mode === 'names') {
    const list = String(settings.namesPool || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
    const uniq = [...new Set(list)].slice(0, 1000);
    if (uniq.length > 0) return { pool: uniq.map((nm, i) => ({ id: 'n-' + i, label: nm })), note: null };
    return numbersPool('이름 목록이 비어 있어 번호 추첨으로 대체합니다.');
  }
  return numbersPool(null);
}
function numbersPool(note) {
  const n = settings.participantCount;
  const pool = [];
  for (let i = 1; i <= n; i++) pool.push({ id: 'num-' + i, label: String(i) });
  return { pool, note };
}

/* ───────────────────────── Timers (pause-aware) ───────────────────────── */

function gLater(ms, fn) {
  const g = game;
  if (!g) return null;
  const rec = { fn, remaining: ms, due: Date.now() + ms, handle: null };
  rec.handle = setTimeout(() => {
    g.timers = g.timers.filter((t) => t !== rec);
    if (g !== game || phase !== 'playing') return;
    try { fn(); } catch (e) { console.error('timer error:', e); }
  }, ms);
  g.timers.push(rec);
  return rec;
}
function pauseGameTimers(g) {
  if (!g) return;
  const t = Date.now();
  for (const rec of g.timers) {
    if (rec.handle) { clearTimeout(rec.handle); rec.handle = null; rec.remaining = Math.max(0, rec.due - t); }
  }
}
function resumeGameTimers(g) {
  if (!g) return;
  const t = Date.now();
  for (const rec of g.timers) {
    if (!rec.handle) {
      rec.due = t + rec.remaining;
      rec.handle = setTimeout(() => {
        g.timers = g.timers.filter((x) => x !== rec);
        if (g !== game || phase !== 'playing') return;
        try { rec.fn(); } catch (e) { console.error('timer error:', e); }
      }, rec.remaining);
    }
  }
}
function clearGameTimers(g) {
  if (!g) return;
  for (const rec of g.timers) { if (rec.handle) clearTimeout(rec.handle); }
  g.timers = [];
}

/* ───────────────────────── Broadcast ───────────────────────── */

function hostState() {
  return {
    phase,
    paused: phase === 'paused',
    settings: { ...settings },
    games: GAMES,
    participants: sortedParticipants().map((p) => ({
      id: p.id, nickname: p.nickname, team: p.team, score: p.score, color: p.color, connected: p.connected
    })),
    scores: sortedParticipants().slice(0, 100).map((p) => ({ id: p.id, nickname: p.nickname, score: p.score, team: p.team, color: p.color, connected: p.connected })),
    teamScores: settings.teamMode ? teamScores() : [],
    danmaku: { enabled: settings.danmaku, items: danmakuItems.slice(-40) },
    hostCount: hostSockets.size,
    game: game ? game.hostSnapshot() : null,
    serverNow: Date.now()
  };
}

function playState(clientId) {
  const p = clientId ? participants.get(clientId) : null;
  const sorted = sortedParticipants();
  const rank = p ? sorted.findIndex((x) => x.id === p.id) + 1 : null;
  const current = GAMES.find((g) => g.id === settings.game) || GAMES[0];
  return {
    phase,
    paused: phase === 'paused',
    settings: {
      game: settings.game, teamMode: settings.teamMode, difficulty: settings.difficulty,
      teamCount: settings.teamCount, participantCount: settings.participantCount,
      drawMode: settings.drawMode, drawCount: settings.drawCount, prizeCount: settings.prizeCount
    },
    games: GAMES,
    currentGame: current,
    me: p ? { id: p.id, nickname: p.nickname, team: p.team, score: p.score, color: p.color, rank } : null,
    topScores: sorted.slice(0, 5).map((x) => ({ nickname: x.nickname, score: x.score, team: x.team, color: x.color })),
    teamScores: settings.teamMode ? teamScores().slice(0, 8) : [],
    game: game ? game.playSnapshot(clientId) : null,
    danmakuEnabled: settings.danmaku,
    joinedCount: participants.size,
    serverNow: Date.now()
  };
}

function broadcastHost() { hostNsp.emit('state', hostState()); }
let hostBcTimer = null;
function broadcastHostThrottled(ms) {
  if (hostBcTimer) return;
  hostBcTimer = setTimeout(() => { hostBcTimer = null; try { broadcastHost(); } catch (e) { /* ignore */ } }, ms || 250);
}
function broadcastPlay() {
  for (const socket of playNsp.sockets.values()) {
    try { socket.emit('state', playState(socket.data.clientId || null)); } catch (e) { /* ignore */ }
  }
}
function broadcastAll() { broadcastHost(); broadcastPlay(); }
function emitTick(obj) { hostNsp.emit('tick', obj); playNsp.emit('tick', obj); }
function emitEvent(name, data, toPlay) {
  hostNsp.emit('event', { name, data });
  if (toPlay !== false) playNsp.emit('event', { name, data });
}
function toastHost(msg, kind) { hostNsp.emit('toast', { msg, kind: kind || 'info' }); }
function rateOk(socket, key, max, windowMs) {
  const t = Date.now();
  socket.data.rl = socket.data.rl || {};
  const arr = socket.data.rl[key] || (socket.data.rl[key] = []);
  while (arr.length && t - arr[0] > windowMs) arr.shift();
  if (arr.length >= max) return false;
  arr.push(t);
  return true;
}

/* ═════════════════════════════ GAMES ═════════════════════════════ */

/* ─────────── 1. 🚣 조정 광클 배틀 ─────────── */

function createRowing() {
  const g = {
    id: 'rowing', timers: [], status: 'ready', countdown: 0, elapsed: 0, zoom: false,
    racers: [], results: null, maxV: 3.5, tapPower: 0.34, botRate: [9, 12], botAcc: {}
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    g.maxV = D.rowMaxV;
    g.tapPower = g.maxV * 0.097; // equilibrium speed at ~10.3 taps/s hits the cap
    g.botRate = D.rowBot;
    g.racers = buildRaceEntities(10).map((r) => ({ ...r, progress: 0, v: 0, finishTime: null, taps: 0, rank: null }));
    g.botAcc = {};
    g.countdown = 3.2; g.elapsed = 0; g.zoom = false; g.results = null; g.status = 'countdown';
    return true;
  };

  function applyTap(r) {
    if (!r || r.finishTime != null) return;
    r.v = Math.min(g.maxV, r.v + g.tapPower);
    r.taps++;
  }
  g.applyTap = applyTap;

  function frame() {
    return {
      t: 'rowing', status: g.status,
      countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
      elapsed: Math.round(g.elapsed), zoom: g.zoom,
      racers: g.racers.map((r) => [r.id, round2(r.progress), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.taps])
    };
  }

  g.tick = function (dt) {
    if (g.status === 'countdown') {
      g.countdown -= dt;
      if (g.countdown <= 0) { g.countdown = 0; g.status = 'racing'; g.elapsed = 0; emitEvent('rowing:go', {}); }
      emitTick(frame());
      return;
    }
    if (g.status !== 'racing') return;
    g.elapsed += dt * 1000;
    for (const r of g.racers) {
      if (r.finishTime != null) continue;
      if (r.isBot) {
        const rate = g.botRate[0] + (g.botRate[1] - g.botRate[0]) * idFrac(r.id);
        let acc = (g.botAcc[r.id] || 0) + rate * dt;
        let whole = Math.floor(acc);
        g.botAcc[r.id] = acc - whole;
        while (whole-- > 0) applyTap(r);
      }
      r.v *= Math.exp(-dt / 0.9);
      r.progress += r.v * dt;
      if (r.progress >= 100) {
        r.progress = 100;
        r.finishTime = g.elapsed;
      }
    }
    g.zoom = g.elapsed >= 5000;
    const finished = g.racers.filter((r) => r.finishTime != null).length;
    if (finished >= g.racers.length || g.elapsed > 150000) { finishRace('rowing'); return; }
    emitTick(frame());
  };

  function finishRace(kind) {
    if (g.status === 'finished') return;
    g.status = 'finished';
    g.elapsed = g.elapsed;
    const sorted = g.racers.slice().sort((a, b) => {
      const fa = a.finishTime == null ? Infinity : a.finishTime;
      const fb = b.finishTime == null ? Infinity : b.finishTime;
      if (fa !== fb) return fa - fb;
      return b.progress - a.progress;
    });
    const pts = [100, 70, 50, 35, 25, 15, 10, 5];
    g.results = sorted.map((r, i) => {
      r.rank = i + 1;
      if (r.finishTime != null) awardEntity(r, i < pts.length ? pts[i] : 2);
      return {
        rank: i + 1, id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot,
        finishTime: r.finishTime == null ? null : Math.round(r.finishTime),
        progress: Math.round(r.progress * 10) / 10, taps: r.taps
      };
    });
    phase = 'finished'; pausedAt = null;
    clearGameTimers(g);
    emitEvent(kind + ':finish', { results: g.results });
    broadcastAll();
  }
  g.finishRace = finishRace;

  g.playAction = function (type, payload, p, socket) {
    if (g.status !== 'racing') return;
    if (type === 'row') {
      if (!rateOk(socket, 'row', 25, 1000)) return;
      let r;
      if (settings.teamMode) r = g.racers.find((x) => x.isTeam && x.team === p.team);
      else r = g.racers.find((x) => x.id === p.id);
      if (r) applyTap(r);
    }
  };

  g.action = function (type, payload) {
    if (type === 'row') {
      if (g.status !== 'racing') { toastHost('레이스 중에만 젓기를 사용할 수 있습니다.', 'warn'); return; }
      let r = payload && payload.racerId ? g.racers.find((x) => x.id === payload.racerId) : null;
      if (!r) r = g.racers.find((x) => x.finishTime == null) || g.racers[0];
      applyTap(r);
    } else if (type === 'end') {
      if (g.status === 'racing' || g.status === 'countdown') finishRace('rowing');
    }
  };

  const racerInfo = (r) => ({ id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot, team: r.team || null });

  g.hostSnapshot = function () {
    return {
      id: 'rowing', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed),
      zoom: g.zoom, results: g.results, maxV: g.maxV,
      racers: g.racers.map(racerInfo)
    };
  };
  g.playSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    return {
      id: 'rowing', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed),
      zoom: g.zoom, results: g.results, racers: g.racers.map(racerInfo),
      myRacerId: p ? (settings.teamMode ? 'team-' + p.team : p.id) : null,
      total: g.racers.length
    };
  };
  return g;
}

/* ─────────── 2. 🎲 로또 추첨기 ─────────── */

function createLotto() {
  const g = {
    id: 'lotto', timers: [], status: 'ready', pool: [], remaining: [], drawn: [],
    auto: false, lastDrawn: null, seq: 0, poolNote: null
  };

  g.refreshPool = function () {
    if (g.status === 'playing') return;
    const built = buildDrawPool();
    g.pool = built.pool; g.poolNote = built.note;
    g.remaining = g.pool.slice(); g.drawn = []; g.seq = 0; g.lastDrawn = null; g.auto = false; g.status = 'ready';
  };
  g.refreshPool();

  g.start = function () {
    if (g.status === 'playing') return true;
    if (g.drawn.length > 0 && g.remaining.length === 0) g.refreshPool();
    if (g.drawn.length === 0 && g.pool.length === 0) g.refreshPool();
    if (g.pool.length === 0) { toastHost('추첨 풀이 비어 있습니다. 추첨 설정을 확인하세요.', 'warn'); return false; }
    g.status = 'playing'; g.auto = false;
    gLater(600, () => { if (g.status === 'playing' && g.drawn.length === 0) drawNext(); });
    return true;
  };

  function drawNext() {
    if (g.status !== 'playing') return;
    if (g.drawn.length >= settings.drawCount || g.remaining.length === 0) { finishLotto(); return; }
    const idx = crypto.randomInt(g.remaining.length);
    const entry = g.remaining.splice(idx, 1)[0];
    g.seq++;
    const rec = { id: entry.id, label: entry.label, order: g.seq };
    g.drawn.push(rec); g.lastDrawn = rec;
    for (const p of participants.values()) { if (p.nickname === entry.label) { addScore(p.id, 50); break; } }
    emitEvent('lotto:ball', { label: rec.label, order: rec.order, remaining: g.remaining.length, poolSize: g.pool.length });
    broadcastAll();
    if (g.drawn.length >= settings.drawCount || g.remaining.length === 0) {
      finishLotto();
    } else if (g.auto) {
      gLater(4300, () => { if (g.auto && g.status === 'playing') drawNext(); });
    }
  }

  function finishLotto() {
    if (g.status === 'finished') return;
    g.status = 'finished'; g.auto = false; phase = 'finished'; pausedAt = null;
    emitEvent('lotto:done', { drawn: g.drawn });
    broadcastAll();
  }

  g.action = function (type) {
    if (type === 'lotto:draw') {
      if (g.status !== 'playing') { toastHost('먼저 [▶ 시작]을 눌러 추첨을 시작하세요.', 'warn'); return; }
      drawNext();
    } else if (type === 'lotto:auto') {
      if (g.status !== 'playing') { toastHost('먼저 [▶ 시작]을 눌러 추첨을 시작하세요.', 'warn'); return; }
      g.auto = !g.auto;
      if (g.auto) drawNext();
      broadcastAll();
    } else if (type === 'lotto:finish') {
      if (g.status === 'playing') finishLotto();
    }
  };

  g.hostSnapshot = function () {
    return {
      id: 'lotto', status: g.status, poolSize: g.pool.length, remaining: g.remaining.length,
      drawn: g.drawn, auto: g.auto, lastDrawn: g.lastDrawn, drawCount: settings.drawCount,
      poolPreview: g.pool.slice(0, 24).map((e) => e.label),
      remainingPreview: g.remaining.slice(0, 70).map((e) => e.label), poolNote: g.poolNote
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'lotto', status: g.status, drawn: g.drawn, lastDrawn: g.lastDrawn,
      remaining: g.remaining.length, poolSize: g.pool.length, drawCount: settings.drawCount
    };
  };
  return g;
}

/* ─────────── 3. ⭕ OX 퀴즈 (30문항 · 10초 타이머 · 누적 점수) ─────────── */

const OX_CATEGORIES = { nonsense: '넌센스', history: '역사', general: '상식' };
const OX_DIFF_POINTS = { '하': 1, '중': 2, '상': 3 };
const OX_TIME_MS = 10000;

/**
 * OX 퀴즈 문제 은행 — 넌센스 10 · 역사 10 · 상식 10 = 총 30문항.
 * 난이도 하(1점) / 중(2점) / 상(3점). 기본 순서는 세 카테고리를 번갈아 배치하고
 * 난이도가 낮은 문제에서 높은 문제로 올라가도록 구성했다.
 */
const OX_QUESTIONS = [
  /* ── 난이도 하 (1점) ── */
  { category: 'nonsense', difficulty: '하', q: '‘토마토’를 거꾸로 읽으면 ‘토마토’이다.', ans: 'O', explain: '앞으로 읽어도 뒤로 읽어도 똑같은 회문(回文) 단어이다.' },
  { category: 'history', difficulty: '하', q: '세종대왕은 한글을 창제했다.', ans: 'O', explain: '1443년 훈민정음을 창제하고 1446년에 반포했다.' },
  { category: 'general', difficulty: '하', q: '대한민국의 수도는 서울이다.', ans: 'O', explain: '대한민국의 수도는 서울특별시이다.' },
  { category: 'nonsense', difficulty: '하', q: '‘치킨’을 거꾸로 읽으면 ‘니킥’이다.', ans: 'O', explain: '치킨을 뒤에서부터 읽으면 ‘니킥’이 된다.' },
  { category: 'history', difficulty: '하', q: '신라의 수도는 경주였다.', ans: 'O', explain: '신라는 경주(금성)를 수도로 삼았다.' },
  { category: 'general', difficulty: '하', q: '1년은 12개월이다.', ans: 'O', explain: '1년은 12개월, 365일(윤년은 366일)이다.' },
  { category: 'nonsense', difficulty: '하', q: '‘사흘’은 4일을 뜻한다.', ans: 'X', explain: '사흘은 3일이고 나흘이 4일이다.' },
  { category: 'history', difficulty: '하', q: '광복절은 8월 15일이다.', ans: 'O', explain: '1945년 8월 15일 일본의 항복으로 광복을 맞았다.' },
  { category: 'general', difficulty: '하', q: '펭귄은 날 수 있는 새이다.', ans: 'X', explain: '펭귄은 새이지만 하늘을 날지 못하고 물속을 헤엄친다.' },
  { category: 'nonsense', difficulty: '하', q: '‘물고기’의 반대말은 ‘불고기’다.', ans: 'O', explain: '물↔불을 바꾼 말장난이며 실제 반대말은 아니다.' },
  { category: 'history', difficulty: '하', q: '조선의 마지막 왕은 고종이다.', ans: 'X', explain: '조선의 마지막 왕은 순종이다. 고종은 대한제국을 선포한 황제다.' },
  { category: 'general', difficulty: '하', q: '거미는 곤충이다.', ans: 'X', explain: '거미는 다리가 8개인 절지동물로, 다리가 6개인 곤충이 아니다.' },

  /* ── 난이도 중 (2점) ── */
  { category: 'nonsense', difficulty: '중', q: '‘오리무중(五里霧中)’은 오리가 다섯 마리 없다는 뜻이다.', ans: 'X', explain: '‘오 리(5리) 안이 짙은 안개 속’이라는 뜻으로, 오리와는 관계없다.' },
  { category: 'history', difficulty: '중', q: '조선은 1392년 이성계가 세웠다.', ans: 'O', explain: '이성계가 1392년 조선을 건국했다.' },
  { category: 'general', difficulty: '중', q: '인체에서 가장 큰 내장 기관은 간이다.', ans: 'O', explain: '가장 큰 내장 기관은 간이고, 몸 전체에서 가장 큰 기관은 피부이다.' },
  { category: 'nonsense', difficulty: '중', q: '‘썰렁해’는 실제로 있는 바다 이름이다.', ans: 'X', explain: '‘썰렁해’는 추운 바다를 빗댄 말장난이며 실제 지명이 아니다.' },
  { category: 'history', difficulty: '중', q: '고구려를 세운 사람은 온조왕이다.', ans: 'X', explain: '고구려는 주몽(동명성왕)이 세웠고, 백제를 세운 사람이 온조왕이다.' },
  { category: 'general', difficulty: '중', q: '물은 1기압에서 100℃에 끓는다.', ans: 'O', explain: '1기압 기준 물의 끓는점은 100℃이다.' },
  { category: 'nonsense', difficulty: '중', q: '‘소주’를 거꾸로 읽으면 ‘주소’이다.', ans: 'O', explain: '소주를 뒤에서부터 읽으면 ‘주소’가 된다.' },
  { category: 'history', difficulty: '중', q: '3·1 운동은 1919년 3월 1일에 일어났다.', ans: 'O', explain: '1919년 3월 1일 독립선언서를 발표하며 전국으로 퍼져 나갔다.' },
  { category: 'general', difficulty: '중', q: '빛은 소리보다 느리게 전달된다.', ans: 'X', explain: '빛은 초속 약 30만 km, 소리는 공기 중 초속 약 340m로 빛이 훨씬 빠르다.' },

  /* ── 난이도 상 (3점) ── */
  { category: 'nonsense', difficulty: '상', q: '‘별똥별’을 거꾸로 읽으면 ‘별똥별’이다.', ans: 'O', explain: '앞뒤를 뒤집어도 같은 회문(回文) 단어이다.' },
  { category: 'history', difficulty: '상', q: '삼국통일을 이룬 나라는 고구려이다.', ans: 'X', explain: '신라가 당과 연합해 백제·고구려를 멸망시키고 삼국을 통일했다.' },
  { category: 'general', difficulty: '상', q: '태양계에서 가장 뜨거운 행성은 수성이다.', ans: 'X', explain: '가장 뜨거운 행성은 금성이다. 짙은 이산화탄소 대기의 온실효과 때문이다.' },
  { category: 'nonsense', difficulty: '상', q: '‘신발’을 거꾸로 읽으면 ‘발신’이다.', ans: 'O', explain: '신발을 뒤에서부터 읽으면 ‘발신’이 된다.' },
  { category: 'history', difficulty: '상', q: '임진왜란은 1592년부터 1598년까지 7년간 이어졌다.', ans: 'O', explain: '1592년 발발해 정유재란까지 이어지다 1598년에 끝났다.' },
  { category: 'general', difficulty: '상', q: '인류가 처음으로 달에 착륙한 것은 1969년이다.', ans: 'O', explain: '1969년 7월 아폴로 11호가 달에 착륙했다.' },
  { category: 'nonsense', difficulty: '상', q: '‘국수’를 거꾸로 읽으면 ‘수국’이다.', ans: 'O', explain: '국수를 뒤에서부터 읽으면 꽃 이름인 ‘수국’이 된다.' },
  { category: 'history', difficulty: '상', q: '대한제국은 1897년 고종이 황제에 오르며 선포되었다.', ans: 'O', explain: '1897년 고종이 환구단에서 황제로 즉위하고 국호를 대한제국으로 정했다.' },
  { category: 'general', difficulty: '상', q: '지구에서 가장 깊은 바다는 마리아나 해구다.', ans: 'O', explain: '태평양의 마리아나 해구는 수심이 약 11km에 이른다.' }
];

function buildOxList() {
  const cat = settings.oxCategory || 'all';
  const dif = settings.oxDifficulty || 'all';
  let list = OX_QUESTIONS.filter((q) => (cat === 'all' || q.category === cat) && (dif === 'all' || q.difficulty === dif));
  if (settings.oxShuffle) list = shuffle(list);
  return list.map((q) => ({
    ...q,
    categoryName: OX_CATEGORIES[q.category] || q.category,
    points: OX_DIFF_POINTS[q.difficulty] || 1
  }));
}

function createOx() {
  const g = {
    id: 'ox', timers: [], status: 'ready',
    list: [], idx: -1, round: 0, questionNo: 0,
    question: '', answer: '', explain: '', difficulty: '', category: '', categoryName: '',
    points: 0, isCustom: false, timeLimitMs: OX_TIME_MS, endsAt: null,
    responses: {}, tally: null, correctCount: 0,
    history: [], results: null, tickAcc: 0
  };

  function resetCurrentFields() {
    g.question = ''; g.answer = ''; g.explain = ''; g.difficulty = ''; g.category = ''; g.categoryName = '';
    g.points = 0; g.isCustom = false; g.timeLimitMs = OX_TIME_MS; g.endsAt = null;
    g.responses = {}; g.tally = null; g.correctCount = 0; g.questionNo = 0;
  }

  function prepare() {
    g.list = buildOxList();
    g.idx = -1; g.round = 0; g.history = []; g.results = null; g.tickAcc = 0;
    resetCurrentFields();
    g.status = g.list.length ? 'ready' : 'finished';
  }
  prepare();

  function tallyNow() {
    let O = 0, X = 0;
    for (const c of Object.values(g.responses)) { if (c === 'O') O++; else if (c === 'X') X++; }
    return { O, X };
  }

  function loadQuestion(item, idx) {
    g.idx = idx;
    g.question = String(item.q || item.question || '').slice(0, 300);
    g.answer = (item.ans === 'X' || item.answer === 'X') ? 'X' : 'O';
    g.explain = String(item.explain || '').slice(0, 400);
    g.difficulty = OX_DIFF_POINTS[item.difficulty] ? item.difficulty : '중';
    g.category = item.category || 'general';
    g.categoryName = item.categoryName || OX_CATEGORIES[g.category] || '상식';
    g.points = OX_DIFF_POINTS[g.difficulty] || 1;
    g.isCustom = !!item.isCustom;
    g.questionNo = item.isCustom ? 0 : (idx >= 0 ? idx + 1 : 0);
    g.responses = {}; g.tally = null; g.correctCount = 0; g.endsAt = null;
  }

  function openQuestion(secOverride) {
    clearGameTimers(g);
    let sec = Number(secOverride);
    if (!isFinite(sec) || sec <= 0) sec = OX_TIME_MS / 1000;
    sec = Math.max(3, Math.min(120, sec));
    g.timeLimitMs = Math.round(sec * 1000);
    g.endsAt = Date.now() + g.timeLimitMs;
    g.responses = {}; g.tally = null; g.correctCount = 0; g.tickAcc = 0;
    g.round++;
    g.status = 'open';
    if (phase === 'finished' || phase === 'lobby') { phase = 'playing'; pausedAt = null; }
    gLater(g.timeLimitMs, () => { if (g.status === 'open') revealOx(true); });
    emitEvent('ox:ask', {
      round: g.round, questionNo: g.questionNo, totalQuestions: g.list.length, isCustom: g.isCustom,
      question: g.question, category: g.category, categoryName: g.categoryName,
      difficulty: g.difficulty, points: g.points, timeLimitMs: g.timeLimitMs, endsAt: g.endsAt
    });
    broadcastAll();
  }

  function revealOx(auto) {
    if (g.status !== 'open') return;
    clearGameTimers(g);
    g.status = 'revealed'; g.endsAt = null;
    const t = tallyNow(); g.tally = t;
    const answered = Object.keys(g.responses).length;
    let correct = 0;
    for (const [cid, choice] of Object.entries(g.responses)) {
      if (choice === g.answer) { addScore(cid, g.points); correct++; }
    }
    g.correctCount = correct;
    const rec = {
      round: g.round, questionNo: g.questionNo, isCustom: g.isCustom, question: g.question,
      category: g.category, categoryName: g.categoryName, difficulty: g.difficulty, points: g.points,
      answer: g.answer, explain: g.explain, tally: t, answered, correctCount: correct, auto: !!auto
    };
    g.history.push(rec);
    if (g.history.length > 100) g.history.shift();
    emitEvent('ox:reveal', { ...rec, total: answered });
    broadcastAll();
  }

  function finishOx() {
    if (g.status === 'finished') return;
    clearGameTimers(g);
    g.status = 'finished'; g.endsAt = null; phase = 'finished'; pausedAt = null;
    g.results = sortedParticipants().map((p, i) => ({
      rank: i + 1, id: p.id, nickname: p.nickname, team: p.team, color: p.color, score: p.score
    }));
    emitEvent('ox:finish', { results: g.results.slice(0, 10), totalQuestions: g.history.length });
    broadcastAll();
  }

  g.start = function () {
    clearGameTimers(g);
    prepare();
    return true;
  };

  g.action = function (type, payload) {
    if (type === 'ox:start') {
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 시작하세요.', 'warn'); return; }
      if (g.status === 'open') { toastHost('이미 문제가 진행 중입니다.', 'warn'); return; }
      if (g.status === 'revealed') { toastHost('다음 문제는 [⏭ 다음 문제]를 누르세요.', 'warn'); return; }
      if (g.status === 'finished') { toastHost('모든 문제가 끝났습니다. [🔄 새 게임] 또는 초기화로 다시 시작하세요.', 'warn'); return; }
      if (!g.list.length) g.list = buildOxList();
      if (!g.list.length) { toastHost('출제할 문제가 없습니다.', 'warn'); return; }
      if (g.idx < 0) loadQuestion(g.list[0], 0);
      openQuestion();
    } else if (type === 'ox:reveal') {
      if (g.status === 'open') revealOx(false);
      else toastHost('진행 중인 문제가 없습니다.', 'warn');
    } else if (type === 'ox:next' || type === 'ox:advance') {
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 진행하세요.', 'warn'); return; }
      if (g.status === 'open') revealOx(false);
      if (g.status === 'finished') { toastHost('마지막 문제까지 모두 끝났습니다.', 'warn'); return; }
      if (!g.list.length) g.list = buildOxList();
      if (g.idx + 1 >= g.list.length) { finishOx(); return; }
      loadQuestion(g.list[g.idx + 1], g.idx + 1);
      openQuestion();
    } else if (type === 'ox:ask') {
      // 직접 출제(커스텀 문제) — 기존 기능 유지, 즉시 10초 타이머 시작
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 시작하세요.', 'warn'); return; }
      const q = String((payload && (payload.question || payload.q)) || '').trim().slice(0, 300);
      if (!q) { toastHost('문제 내용을 입력하세요.', 'warn'); return; }
      const ans = payload && (payload.answer === 'X' || payload.ans === 'X') ? 'X' : 'O';
      const explain = String((payload && (payload.explain || payload.explanation)) || '').trim().slice(0, 400);
      const difficulty = payload && OX_DIFF_POINTS[payload.difficulty] ? payload.difficulty : '중';
      loadQuestion({ q, ans, explain, difficulty, category: 'custom', categoryName: '직접 출제', isCustom: true }, g.idx);
      openQuestion(payload && payload.timeLimitSec);
    } else if (type === 'ox:reset') {
      clearGameTimers(g);
      prepare();
      broadcastAll();
    }
  };

  g.playAction = function (type, payload, p) {
    if (type !== 'ox:answer' || g.status !== 'open' || phase !== 'playing' || !p) return;
    if (g.endsAt && Date.now() >= g.endsAt) return; // 10초 경과 후 잠금
    const ch = payload && payload.choice === 'O' ? 'O' : (payload && payload.choice === 'X' ? 'X' : null);
    if (!ch || g.responses[p.id]) return;
    g.responses[p.id] = ch;
    const t = tallyNow();
    emitTick({
      t: 'ox', status: g.status, round: g.round, questionNo: g.questionNo,
      O: t.O, X: t.X, answered: t.O + t.X,
      remainingMs: Math.max(0, (g.endsAt || 0) - Date.now()), timeLimitMs: g.timeLimitMs
    });
    broadcastHostThrottled(100);
  };

  g.tick = function (dt) {
    if (g.status !== 'open') return;
    g.tickAcc += dt * 1000;
    if (g.tickAcc < 100) return;
    g.tickAcc = 0;
    const t = tallyNow();
    emitTick({
      t: 'ox', status: 'open', round: g.round, questionNo: g.questionNo,
      O: t.O, X: t.X, answered: t.O + t.X,
      remainingMs: Math.max(0, (g.endsAt || 0) - Date.now()), timeLimitMs: g.timeLimitMs
    });
  };

  g.onResume = function (ms) { if (g.status === 'open' && g.endsAt) g.endsAt += ms; };

  g.hostSnapshot = function () {
    const liveT = g.status === 'open' ? tallyNow() : null;
    const last = g.history.length ? g.history[g.history.length - 1] : null;
    return {
      id: 'ox', status: g.status,
      question: g.question, answer: g.answer, explain: g.explain,
      category: g.category, categoryName: g.categoryName, difficulty: g.difficulty, points: g.points,
      isCustom: g.isCustom,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt, tally: g.tally, liveTally: liveT,
      correctCount: g.correctCount, answered: Object.keys(g.responses).length,
      round: g.round, questionNo: g.questionNo, totalQuestions: g.list.length,
      idx: g.idx, bankTotal: OX_QUESTIONS.length,
      history: g.history.slice(-30), results: g.results, lastReveal: last,
      totalPlayers: participants.size
    };
  };
  g.playSnapshot = function (clientId) {
    const revealed = g.status === 'revealed';
    const mine = clientId ? (g.responses[clientId] || null) : null;
    const p = clientId ? participants.get(clientId) : null;
    const sorted = sortedParticipants();
    const rank = p ? sorted.findIndex((x) => x.id === p.id) + 1 : null;
    const liveT = g.status === 'open' ? tallyNow() : null;
    return {
      id: 'ox', status: g.status, question: g.question,
      category: g.category, categoryName: g.categoryName, difficulty: g.difficulty, points: g.points,
      isCustom: g.isCustom,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt, round: g.round,
      questionNo: g.questionNo, totalQuestions: g.list.length,
      answered: Object.keys(g.responses).length, liveTally: liveT,
      tally: revealed ? g.tally : null,
      answer: revealed ? g.answer : null,
      explain: revealed ? g.explain : null,
      correctCount: revealed ? g.correctCount : 0,
      meAnswer: mine,
      meCorrect: revealed ? (mine ? mine === g.answer : null) : null,
      meAwarded: revealed && mine && mine === g.answer ? g.points : 0,
      meScore: p ? p.score : null,
      meRank: rank,
      totalPlayers: participants.size,
      historyCount: g.history.length,
      results: g.results ? g.results.slice(0, 10) : null
    };
  };
  return g;
}

/* ─────────── 4. 🔤 초성 퀴즈 ─────────── */

function createChosung() {
  const g = {
    id: 'chosung', timers: [], status: 'ready', chosung: '', hint: '', answers: [],
    timeLimitMs: 20000, endsAt: null, round: 0, winners: [], wrongFeed: [], correctMap: {}, totalCorrect: 0
  };

  g.start = function () { return true; };

  function norm(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, '').replace(/[.!?,~'"()\[\]…·]/g, '');
  }

  function revealChosung() {
    if (g.status !== 'open') return;
    g.status = 'revealed'; g.endsAt = null;
    emitEvent('chosung:reveal', { answers: g.answers, winners: g.winners });
    broadcastAll();
  }

  g.action = function (type, payload) {
    if (type === 'chosung:ask') {
      const ch = String((payload && payload.chosung) || '').trim().slice(0, 40);
      const hint = String((payload && payload.hint) || '').trim().slice(0, 120);
      const raw = Array.isArray(payload && payload.answers) ? payload.answers.join(',') : String((payload && payload.answers) || '');
      const answers = raw.split(/[,\n/]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
      let sec = Number(payload && payload.timeLimitSec);
      if (!isFinite(sec) || sec <= 0) sec = DIFF[settings.difficulty].chosungSec;
      sec = Math.max(5, Math.min(180, sec));
      if (!ch) { toastHost('초성을 입력하세요. (예: ㄷㅎㅁㄱ)', 'warn'); return; }
      if (answers.length === 0) { toastHost('정답을 입력하세요. (쉼표로 여러 정답 허용)', 'warn'); return; }
      clearGameTimers(g);
      if (phase === 'finished' || phase === 'lobby') { phase = 'playing'; pausedAt = null; }
      g.chosung = ch; g.hint = hint; g.answers = answers;
      g.timeLimitMs = Math.round(sec * 1000); g.endsAt = Date.now() + g.timeLimitMs;
      g.winners = []; g.wrongFeed = []; g.correctMap = {}; g.totalCorrect = 0; g.round++; g.status = 'open';
      gLater(g.timeLimitMs, () => { if (g.status === 'open') revealChosung(); });
      emitEvent('chosung:ask', { round: g.round, chosung: ch, hint, timeLimitMs: g.timeLimitMs, endsAt: g.endsAt });
      broadcastAll();
    } else if (type === 'chosung:reveal') {
      if (g.status === 'open') revealChosung();
    } else if (type === 'chosung:reset') {
      clearGameTimers(g);
      g.status = 'ready'; g.chosung = ''; g.hint = ''; g.answers = []; g.endsAt = null; g.winners = []; g.wrongFeed = []; g.correctMap = {}; g.totalCorrect = 0;
      broadcastAll();
    }
  };

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'chosung:submit' || g.status !== 'open') return;
    if (g.correctMap[p.id]) return;
    if (!rateOk(socket, 'chosung', 2, 1500)) return;
    const text = String((payload && payload.text) || '').trim().slice(0, 40);
    if (!text) return;
    const nt = norm(text);
    const ok = nt.length > 0 && g.answers.some((a) => norm(a) === nt);
    const elapsed = Math.max(0, g.timeLimitMs - Math.max(0, g.endsAt - Date.now()));
    if (ok) {
      const rank = g.winners.length + 1;
      const pts = [100, 70, 50, 30, 20, 10][Math.min(rank - 1, 5)] || 10;
      const w = { id: p.id, nickname: p.nickname, team: p.team, color: p.color, answer: text, rank, elapsedMs: Math.round(elapsed), points: pts };
      g.winners.push(w); g.correctMap[p.id] = w; g.totalCorrect++; addScore(p.id, pts);
      emitEvent('chosung:correct', w);
      broadcastHost();
    } else {
      g.wrongFeed.push({ nickname: p.nickname, text });
      if (g.wrongFeed.length > 30) g.wrongFeed.shift();
      emitEvent('chosung:wrong', { id: p.id, nickname: p.nickname, text, total: g.wrongFeed.length });
    }
  };

  g.onResume = function (ms) { if (g.status === 'open' && g.endsAt) g.endsAt += ms; };

  g.hostSnapshot = function () {
    return {
      id: 'chosung', status: g.status, chosung: g.chosung, hint: g.hint, answers: g.answers,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt, round: g.round, winners: g.winners,
      wrongFeed: g.wrongFeed.slice(-6), totalCorrect: g.totalCorrect, totalPlayers: participants.size
    };
  };
  g.playSnapshot = function (clientId) {
    const mine = clientId ? g.correctMap[clientId] : null;
    const revealed = g.status === 'revealed';
    return {
      id: 'chosung', status: g.status, chosung: g.chosung, hint: g.hint,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt, round: g.round,
      winners: g.winners.map((w) => ({ nickname: w.nickname, answer: w.answer, rank: w.rank, color: w.color })),
      answers: revealed ? g.answers : null,
      meCorrect: !!mine, meRank: mine ? mine.rank : null,
      totalPlayers: participants.size
    };
  };
  return g;
}

/* ─────────── 5. 🎈 풍선 터뜨리기 ─────────── */

function createBalloon() {
  const g = { id: 'balloon', timers: [], status: 'ready', total: 0, popped: 0, byId: {}, names: {}, points: 10, results: null };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    g.total = Math.max(10, Math.min(200, settings.participantCount * 2));
    g.popped = 0; g.byId = {}; g.names = {}; g.points = D.balloonPoints; g.results = null;
    g.status = 'playing';
    return true;
  };

  function topBy() {
    return Object.keys(g.byId).map((id) => ({ id, nickname: g.names[id] || '?', count: g.byId[id] }))
      .sort((a, b) => b.count - a.count).slice(0, 5);
  }

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'balloon:pop' || g.status !== 'playing' || phase !== 'playing') return;
    if (!rateOk(socket, 'balloon', 10, 1000)) return;
    g.popped++; g.byId[p.id] = (g.byId[p.id] || 0) + 1; g.names[p.id] = p.nickname;
    addScore(p.id, g.points);
    emitEvent('balloon:pop', {
      popper: p.id, nickname: p.nickname, team: p.team, color: p.color,
      points: g.points, popped: g.popped, total: g.total, myPops: g.byId[p.id]
    });
    if (g.popped >= g.total) finishBalloon(); else broadcastHostThrottled(250);
  };

  g.action = function (type) {
    if (type === 'balloon:popHost') {
      if (g.status !== 'playing') return;
      g.popped++;
      emitEvent('balloon:pop', { popper: null, nickname: '호스트', color: '#64748b', points: 0, popped: g.popped, total: g.total, host: true });
      if (g.popped >= g.total) finishBalloon(); else broadcastHost();
    } else if (type === 'balloon:end') {
      if (g.status === 'playing') finishBalloon();
    }
  };

  function finishBalloon() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null;
    const list = Object.keys(g.byId).map((id) => ({ id, nickname: g.names[id] || '?', count: g.byId[id] }))
      .sort((a, b) => b.count - a.count);
    const results = list.map((r, i) => ({ ...r, rank: i + 1 }));
    [100, 70, 50, 30, 20, 10].forEach((pts, i) => { if (results[i]) addScore(results[i].id, pts); });
    g.results = results;
    emitEvent('balloon:finish', { results });
    broadcastAll();
  }

  g.hostSnapshot = function () {
    return { id: 'balloon', status: g.status, total: g.total, popped: g.popped, points: g.points, top: topBy(), results: g.results };
  };
  g.playSnapshot = function (clientId) {
    return { id: 'balloon', status: g.status, total: g.total, popped: g.popped, myPops: (clientId && g.byId[clientId]) || 0, top: topBy(), results: g.results ? g.results.slice(0, 5) : null };
  };
  return g;
}

/* ─────────── 6. 🙈 눈감고 10초 ─────────── */

function createTen() {
  const g = {
    id: 'ten', timers: [], status: 'ready', targetMs: 10000, startedAt: null,
    users: {}, results: null, finishedCount: 0, countingCount: 0, pauseOffsetMs: 0
  };

  g.start = function () {
    g.status = 'playing'; g.startedAt = Date.now(); g.users = {}; g.results = null;
    g.finishedCount = 0; g.countingCount = 0; g.pauseOffsetMs = 0;
    gLater(45000, () => { if (g.status === 'playing') finishTen(); });
    emitEvent('ten:start', { targetMs: g.targetMs });
    return true;
  };

  g.playAction = function (type, payload, p) {
    if (type === 'ten:go') {
      if (g.status !== 'playing' || g.users[p.id]) return;
      g.users[p.id] = { id: p.id, nickname: p.nickname, team: p.team, startAt: Date.now(), stopAt: null, elapsed: null };
      g.countingCount++;
      emitTick({ t: 'ten', counting: g.countingCount, stopped: g.finishedCount, targetMs: g.targetMs });
    } else if (type === 'ten:stop') {
      if (g.status !== 'playing') return;
      const u = g.users[p.id];
      if (!u || u.stopAt) return;
      u.stopAt = Date.now();
      u.elapsed = Math.max(0, u.stopAt - u.startAt - g.pauseOffsetMs);
      g.finishedCount++;
      emitTick({ t: 'ten', counting: g.countingCount, stopped: g.finishedCount, targetMs: g.targetMs });
      if (participants.size > 0 && g.finishedCount >= participants.size) {
        gLater(1200, () => { if (g.status === 'playing') finishTen(); });
      }
    }
  };

  g.action = function (type) {
    if (type === 'ten:finish' && g.status === 'playing') finishTen();
  };

  function finishTen() {
    if (g.status !== 'playing') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const D = DIFF[settings.difficulty];
    const list = Object.values(g.users).filter((u) => u.stopAt).map((u) => {
      const el = u.elapsed; const diff = Math.abs(el - g.targetMs);
      return { id: u.id, nickname: u.nickname, team: u.team, elapsedMs: Math.round(el), diffMs: Math.round(diff) };
    }).sort((a, b) => a.diffMs - b.diffMs || a.elapsedMs - b.elapsedMs);
    list.forEach((r, i) => {
      r.rank = i + 1;
      let pts = [100, 70, 50][i];
      if (pts == null) pts = r.diffMs <= D.tenWin ? 25 : 10;
      else if (r.diffMs <= 200) pts += 20;
      if (settings.difficulty === 'hard') pts = Math.round(pts * 1.2);
      r.points = pts;
      addScore(r.id, pts);
    });
    g.results = list;
    emitEvent('ten:result', { results: list.slice(0, 5), targetMs: g.targetMs });
    broadcastAll();
  }

  g.onResume = function (ms) { g.pauseOffsetMs += ms; };

  g.hostSnapshot = function () {
    return {
      id: 'ten', status: g.status, targetMs: g.targetMs, startedAt: g.startedAt,
      counting: g.countingCount, stopped: g.finishedCount, results: g.results, totalPlayers: participants.size
    };
  };
  g.playSnapshot = function (clientId) {
    const u = clientId ? g.users[clientId] : null;
    const mine = g.results && clientId ? g.results.find((r) => r.id === clientId) : null;
    return {
      id: 'ten', status: g.status, targetMs: g.targetMs,
      counting: g.countingCount, stopped: g.finishedCount, totalPlayers: participants.size,
      meStarted: !!u, meStopped: !!(u && u.stopAt), meResult: mine || null,
      results: g.status === 'finished' && g.results ? g.results.slice(0, 5) : null
    };
  };
  return g;
}

/* ─────────── 7. 🌈 색깔 눈치 게임 ─────────── */

function createColor() {
  const g = {
    id: 'color', timers: [], status: 'ready', round: 0, maxRounds: 10,
    target: null, ink: null, activeColors: [], winMs: 4500, deadline: null,
    choices: {}, alive: new Set(), eliminated: [], roundResults: null, results: null, teamMode: false
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.teamMode = settings.teamMode;
    g.activeColors = COLOR_IDS.slice(0, D.colorCount);
    g.winMs = D.colorWin; g.round = 0; g.maxRounds = 10;
    g.eliminated = []; g.roundResults = null; g.results = null; g.choices = {};
    g.target = null; g.ink = null; g.deadline = null;
    g.alive = new Set([...participants.values()].map((p) => p.id));
    if (g.alive.size === 0) toastHost('참여 중인 관객이 없습니다. 참가자가 입장하면 게임에 반영됩니다.', 'warn');
    g.status = 'intermission';
    gLater(2000, beginRound);
    return true;
  };

  g.onJoin = function (p) {
    if (g.status === 'intermission' && g.round === 0 && !g.teamMode) g.alive.add(p.id);
  };

  function beginRound() {
    if (g.status === 'finished') return;
    g.round++;
    const pool = g.activeColors;
    g.target = randChoice(pool);
    const others = pool.filter((c) => c !== g.target);
    g.ink = randChoice(others);
    g.choices = {}; g.roundResults = null;
    g.deadline = Date.now() + g.winMs;
    g.status = 'round';
    emitEvent('color:round', { round: g.round, target: g.target, ink: g.ink, winMs: g.winMs, deadline: g.deadline, activeColors: g.activeColors });
    broadcastAll();
    gLater(g.winMs, endRound);
  }

  g.playAction = function (type, payload, p) {
    if (type !== 'color:pick' || g.status !== 'round') return;
    if (g.choices[p.id] != null) return;
    if (!g.activeColors.includes(payload && payload.color)) return;
    if (!g.teamMode && !g.alive.has(p.id)) return;
    g.choices[p.id] = payload.color;
    emitTick({ t: 'color', answered: Object.keys(g.choices).length, round: g.round });
  };

  function endRound() {
    if (g.status !== 'round') return;
    const D = DIFF[settings.difficulty];
    const pts = D.colorPoints;
    let correct = 0, wrong = 0;
    const newlyEliminated = [];
    const ps = [...participants.values()];
    if (!g.teamMode) {
      for (const p of ps) {
        if (!g.alive.has(p.id)) continue;
        const c = g.choices[p.id];
        if (c === g.target) { correct++; addScore(p.id, pts); }
        else {
          wrong++; g.alive.delete(p.id);
          g.eliminated.push({ id: p.id, nickname: p.nickname, team: p.team, round: g.round, choice: c || null });
          newlyEliminated.push({ id: p.id, nickname: p.nickname, choice: c || null });
        }
      }
    } else {
      for (const p of ps) {
        const c = g.choices[p.id];
        if (c === g.target) { correct++; addScore(p.id, pts); }
        else if (c) wrong++;
      }
    }
    g.roundResults = {
      round: g.round, target: g.target, ink: g.ink, correct, wrong, eliminated: newlyEliminated,
      aliveCount: g.teamMode ? ps.length : g.alive.size, total: ps.length, answered: Object.keys(g.choices).length
    };
    g.status = 'intermission'; g.deadline = null;
    emitEvent('color:roundEnd', g.roundResults);
    broadcastAll();
    const left = g.teamMode ? ps.length : g.alive.size;
    if ((!g.teamMode && left <= 1) || g.round >= g.maxRounds) gLater(3000, () => finishColor());
    else gLater(2800, beginRound);
  }

  function finishColor() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const ps = [...participants.values()];
    let list;
    if (!g.teamMode) {
      list = ps.map((p) => {
        const el = g.eliminated.find((e) => e.id === p.id);
        return { id: p.id, nickname: p.nickname, team: p.team, color: p.color, score: p.score, survived: g.alive.has(p.id), outRound: el ? el.round : null };
      }).sort((a, b) => (a.survived !== b.survived ? (a.survived ? -1 : 1) : ((b.outRound || 99) - (a.outRound || 99)) || b.score - a.score));
      list.forEach((r, i) => { r.rank = i + 1; });
      [100, 70, 50, 30, 20, 10].forEach((pt, i) => { if (list[i]) addScore(list[i].id, pt); });
    } else {
      list = teamScores().map((t, i) => ({ rank: i + 1, team: t.team, nickname: t.name, color: t.color, score: t.score, survived: true, outRound: null }));
    }
    g.results = list;
    emitEvent('color:finish', { results: list });
    broadcastAll();
  }

  g.onResume = function (ms) { if (g.deadline) g.deadline += ms; };

  g.action = function (type) {
    if (type === 'color:end' && (g.status === 'round' || g.status === 'intermission')) {
      clearGameTimers(g);
      finishColor();
    }
  };

  g.hostSnapshot = function () {
    return {
      id: 'color', status: g.status, round: g.round, maxRounds: g.maxRounds,
      target: g.target, ink: g.ink, activeColors: g.activeColors, winMs: g.winMs, deadline: g.deadline,
      answered: Object.keys(g.choices).length, teamMode: g.teamMode,
      aliveCount: g.teamMode ? participants.size : g.alive.size,
      eliminated: g.eliminated, roundResults: g.roundResults, results: g.results,
      totalPlayers: participants.size
    };
  };
  g.playSnapshot = function (clientId) {
    const mine = clientId ? g.choices[clientId] : null;
    return {
      id: 'color', status: g.status, round: g.round, maxRounds: g.maxRounds,
      target: g.target, ink: g.ink, activeColors: g.activeColors, winMs: g.winMs, deadline: g.deadline,
      teamMode: g.teamMode, roundResults: g.roundResults, results: g.results ? g.results.slice(0, 8) : null,
      meAlive: g.teamMode ? true : (clientId ? g.alive.has(clientId) : false),
      meChoice: mine || null, totalPlayers: participants.size
    };
  };
  return g;
}

/* ─────────── 8. 🏇 경품 달리기 추첨 ─────────── */

function createRacing() {
  const g = {
    id: 'racing', timers: [], status: 'ready', pool: [], poolNote: null,
    remaining: [], drawn: [], lanes: [], winners: [], round: 0, history: [], results: null
  };

  g.refreshPool = function () {
    if (g.status === 'running') return;
    const built = buildDrawPool();
    g.pool = built.pool; g.poolNote = built.note;
    g.remaining = g.pool.slice(); g.drawn = []; g.history = []; g.lanes = []; g.winners = [];
    g.results = null; g.round = 0; g.status = 'ready';
  };
  g.refreshPool();

  g.start = function () {
    if (g.status === 'running') return true;
    if (g.remaining.length === 0) {
      if (g.pool.length === 0) g.refreshPool();
      else { toastHost('모든 후보가 이미 추첨되었습니다. [🔄 새 게임]으로 초기화하세요.', 'warn'); return false; }
    }
    const n = Math.min(settings.prizeCount, g.remaining.length);
    if (n <= 0) { toastHost('추첨할 후보가 없습니다.', 'warn'); return false; }
    const tmp = g.remaining.slice();
    const win = [];
    for (let i = 0; i < n; i++) {
      const idx = crypto.randomInt(tmp.length);
      win.push(tmp.splice(idx, 1)[0]);
    }
    g.remaining = g.remaining.filter((e) => !win.some((w) => w.id === e.id));
    const orderBase = g.drawn.length;
    win.forEach((w, i) => g.drawn.push({ id: w.id, label: w.label, order: orderBase + i + 1 }));

    const laneList = win.map((w) => ({ id: w.id, label: w.label, isWinner: true }));
    const others = g.remaining.slice();
    const laneTarget = Math.min(8, laneList.length + others.length);
    while (laneList.length < laneTarget) {
      const idx = crypto.randomInt(others.length);
      const o = others.splice(idx, 1)[0];
      laneList.push({ id: o.id, label: o.label, isWinner: false });
    }
    const shuffled = shuffle(laneList);
    g.round++;
    g.lanes = shuffled.map((l, i) => ({
      ...l, laneIndex: i,
      finishAt: l.isWinner ? (4.0 + Math.random() * 0.9) : (5.6 + Math.random() * 1.6)
    }));
    g.winners = win.map((w, i) => ({ id: w.id, label: w.label, order: orderBase + i + 1 }));
    g.status = 'running'; g.results = null;
    win.forEach((w) => { for (const p of participants.values()) { if (p.nickname === w.label) { addScore(p.id, 50); break; } } });
    emitEvent('race:start', { round: g.round, lanes: g.lanes, winners: g.winners });
    broadcastAll();
    gLater(8300, () => finishRacing());
    return true;
  };

  function finishRacing() {
    if (g.status !== 'running') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null;
    g.results = { winners: g.winners, lanes: g.lanes };
    g.history.push({ round: g.round, winners: g.winners.map((w) => ({ label: w.label })) });
    emitEvent('race:finish', { winners: g.winners, lanes: g.lanes });
    broadcastAll();
  }

  g.hostSnapshot = function () {
    return {
      id: 'racing', status: g.status, round: g.round, poolSize: g.pool.length, remaining: g.remaining.length,
      drawn: g.drawn, lanes: g.lanes, winners: g.winners, results: g.results, history: g.history,
      poolNote: g.poolNote, prizeCount: settings.prizeCount, poolPreview: g.pool.slice(0, 24).map((e) => e.label)
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'racing', status: g.status, round: g.round, lanes: g.lanes, winners: g.winners,
      drawnCount: g.drawn.length, poolSize: g.pool.length, history: g.history.slice(-6)
    };
  };
  return g;
}

/* ─────────── 9. 🐶 강아지 부르기 ─────────── */

function createDog() {
  const g = {
    id: 'dog', timers: [], status: 'ready', round: 0, windowMs: 6000, endsAt: null,
    calls: {}, names: {}, colors: {}, callTotal: 0, winner: null, results: null, lastTick: 0
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.round++; g.windowMs = D.dogSec * 1000; g.endsAt = Date.now() + g.windowMs;
    g.calls = {}; g.names = {}; g.colors = {}; g.callTotal = 0; g.winner = null; g.results = null;
    g.status = 'calling'; g.lastTick = 0;
    emitEvent('dog:start', { round: g.round, windowMs: g.windowMs, endsAt: g.endsAt });
    gLater(g.windowMs, () => { if (g.status === 'calling') finishDog(); });
    return true;
  };

  function topCallers(n) {
    return Object.keys(g.calls).map((id) => ({ id, nickname: g.names[id], color: g.colors[id], calls: g.calls[id] }))
      .sort((a, b) => b.calls - a.calls).slice(0, n);
  }

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'dog:call' || g.status !== 'calling') return;
    if (!rateOk(socket, 'dog', 12, 1000)) return;
    g.calls[p.id] = (g.calls[p.id] || 0) + 1;
    g.names[p.id] = p.nickname; g.colors[p.id] = p.color; g.callTotal++;
    broadcastHostThrottled(300);
  };

  g.tick = function (dt) {
    if (g.status !== 'calling') return;
    g.lastTick += dt * 1000;
    if (g.lastTick < 150) return;
    g.lastTick = 0;
    emitTick({ t: 'dog', status: g.status, endsAt: g.endsAt, total: g.callTotal, top: topCallers(5), round: g.round });
  };

  function finishDog() {
    if (g.status !== 'calling') return;
    const ids = Object.keys(g.calls);
    let winner = null;
    if (ids.length > 0) {
      const total = ids.reduce((s, id) => s + g.calls[id], 0);
      let r = crypto.randomInt(total);
      for (const id of ids) { r -= g.calls[id]; if (r < 0) { winner = { id, nickname: g.names[id], color: g.colors[id], calls: g.calls[id] }; break; } }
    } else {
      const ps = [...participants.values()];
      if (ps.length > 0) { const p = ps[crypto.randomInt(ps.length)]; winner = { id: p.id, nickname: p.nickname, color: p.color, calls: 0 }; }
    }
    g.winner = winner; g.endsAt = null; g.status = 'finished'; phase = 'finished'; pausedAt = null;
    g.results = { winner, top: topCallers(5), total: g.callTotal };
    if (winner && winner.calls > 0) addScore(winner.id, 100);
    emitEvent('dog:winner', { winner: g.winner, round: g.round, total: g.callTotal });
    broadcastAll();
  }

  g.onResume = function (ms) { if (g.endsAt) g.endsAt += ms; };

  g.hostSnapshot = function () {
    return {
      id: 'dog', status: g.status, round: g.round, windowMs: g.windowMs, endsAt: g.endsAt,
      winner: g.winner, callTotal: g.callTotal, top: topCallers(5), totalPlayers: participants.size, results: g.results
    };
  };
  g.playSnapshot = function (clientId) {
    return {
      id: 'dog', status: g.status, round: g.round, windowMs: g.windowMs, endsAt: g.endsAt,
      winner: g.winner, callTotal: g.callTotal, top: topCallers(5),
      meCalls: (clientId && g.calls[clientId]) || 0, totalPlayers: participants.size
    };
  };
  return g;
}

/* ─────────── 10. 🏎️ 팀 카트 레이스 ─────────── */

function createKart() {
  const g = {
    id: 'kart', timers: [], status: 'ready', countdown: 0, elapsed: 0, laps: 3,
    racers: [], results: null, maxV: 10, tapPower: 0.9, botRate: [9, 12], botAcc: {}
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.maxV = D.kartMaxV; g.tapPower = g.maxV * 0.097; g.botRate = D.kartBot;
    g.laps = 3; g.countdown = 3.2; g.elapsed = 0; g.results = null; g.botAcc = {};
    g.racers = buildRaceEntities(10).map((r) => ({ ...r, dist: 0, lapsDone: 0, v: 0, finishTime: null, taps: 0, rank: null }));
    g.status = 'countdown';
    return true;
  };

  function applyTap(r) {
    if (!r || r.finishTime != null) return;
    r.v = Math.min(g.maxV, r.v + g.tapPower);
    r.taps++;
  }

  function frame() {
    return {
      t: 'kart', status: g.status,
      countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
      elapsed: Math.round(g.elapsed), laps: g.laps,
      racers: g.racers.map((r) => [r.id, round2(r.dist), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.lapsDone])
    };
  }

  g.tick = function (dt) {
    if (g.status === 'countdown') {
      g.countdown -= dt;
      if (g.countdown <= 0) { g.countdown = 0; g.status = 'racing'; g.elapsed = 0; emitEvent('kart:go', {}); }
      emitTick(frame());
      return;
    }
    if (g.status !== 'racing') return;
    g.elapsed += dt * 1000;
    const total = g.laps * 100;
    for (const r of g.racers) {
      if (r.finishTime != null) continue;
      if (r.isBot) {
        const rate = g.botRate[0] + (g.botRate[1] - g.botRate[0]) * idFrac(r.id);
        let acc = (g.botAcc[r.id] || 0) + rate * dt;
        let whole = Math.floor(acc);
        g.botAcc[r.id] = acc - whole;
        while (whole-- > 0) applyTap(r);
      }
      r.v *= Math.exp(-dt / 0.9);
      r.dist += r.v * dt;
      r.lapsDone = Math.min(g.laps, Math.floor(r.dist / 100));
      if (r.dist >= total) { r.dist = total; r.lapsDone = g.laps; r.finishTime = g.elapsed; }
    }
    const finished = g.racers.filter((r) => r.finishTime != null).length;
    if (finished >= g.racers.length || g.elapsed > 180000) { finishKart(); return; }
    emitTick(frame());
  };

  function finishKart() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const sorted = g.racers.slice().sort((a, b) => {
      const fa = a.finishTime == null ? Infinity : a.finishTime;
      const fb = b.finishTime == null ? Infinity : b.finishTime;
      if (fa !== fb) return fa - fb;
      return b.dist - a.dist;
    });
    const pts = [100, 70, 50, 35, 25, 15, 10, 5];
    g.results = sorted.map((r, i) => {
      r.rank = i + 1;
      if (r.finishTime != null) awardEntity(r, i < pts.length ? pts[i] : 2);
      return {
        rank: i + 1, id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot,
        finishTime: r.finishTime == null ? null : Math.round(r.finishTime),
        dist: Math.round(r.dist * 10) / 10, lapsDone: r.lapsDone, taps: r.taps
      };
    });
    emitEvent('kart:finish', { results: g.results });
    broadcastAll();
  }

  g.playAction = function (type, payload, p, socket) {
    if (g.status !== 'racing' || type !== 'boost') return;
    if (!rateOk(socket, 'kart', 25, 1000)) return;
    let r;
    if (settings.teamMode) r = g.racers.find((x) => x.isTeam && x.team === p.team);
    else r = g.racers.find((x) => x.id === p.id);
    if (r) applyTap(r);
  };

  g.action = function (type, payload) {
    if (type === 'boost') {
      if (g.status !== 'racing') { toastHost('레이스 중에만 부스트를 사용할 수 있습니다.', 'warn'); return; }
      let r = payload && payload.racerId ? g.racers.find((x) => x.id === payload.racerId) : null;
      if (!r) r = g.racers.find((x) => x.finishTime == null) || g.racers[0];
      applyTap(r);
    } else if (type === 'end') {
      if (g.status === 'racing' || g.status === 'countdown') finishKart();
    }
  };

  const racerInfo = (r) => ({ id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot, team: r.team || null });

  g.hostSnapshot = function () {
    return { id: 'kart', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed), laps: g.laps, maxV: g.maxV, results: g.results, racers: g.racers.map(racerInfo) };
  };
  g.playSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    return {
      id: 'kart', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed), laps: g.laps,
      results: g.results, racers: g.racers.map(racerInfo),
      myRacerId: p ? (settings.teamMode ? 'team-' + p.team : p.id) : null, total: g.racers.length
    };
  };
  return g;
}

/* ─────────── 11. ❄️ 눈싸움 ─────────── */

function createSnow() {
  const g = {
    id: 'snow', timers: [], status: 'ready', elapsed: 0, maxTime: 80000,
    entities: [], results: null, koOrder: [], hitCount: 0, lastTick: 0, botAcc: {}
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.elapsed = 0; g.results = null; g.koOrder = []; g.hitCount = 0; g.lastTick = 0; g.botAcc = {};
    g.maxTime = D.snowMaxMs;
    g.entities = buildRaceEntities(8).map((e) => ({ ...e, hp: 100, maxHp: 100, alive: true, koAt: null, thrown: 0, hitDealt: 0 }));
    g.status = 'playing';
    return true;
  };

  function aliveList() { return g.entities.filter((e) => e.alive); }

  function frame() {
    return {
      t: 'snow', status: g.status, elapsed: Math.round(g.elapsed),
      entities: g.entities.map((e) => [e.id, Math.round(e.hp), e.alive ? 1 : 0])
    };
  }

  function throwSnow(from, player) {
    if (g.status !== 'playing') return;
    const targets = g.entities.filter((e) => e.alive && e.id !== from.id);
    if (targets.length === 0) return;
    const to = randChoice(targets);
    const D = DIFF[settings.difficulty];
    const dmg = D.snowDmg[0] + crypto.randomInt(D.snowDmg[1] - D.snowDmg[0] + 1);
    to.hp = Math.max(0, to.hp - dmg);
    from.thrown++; from.hitDealt += dmg; g.hitCount++;
    if (player) addScore(player.id, 2);
    let ko = false;
    if (to.hp <= 0 && to.alive) {
      to.alive = false; to.koAt = Math.round(g.elapsed); g.koOrder.push(to.id); ko = true;
    }
    emitEvent('snow:hit', { from: from.id, to: to.id, dmg, hp: Math.round(to.hp), ko, koCount: g.koOrder.length, aliveCount: aliveList().length });
    broadcastHostThrottled(300);
    if (aliveList().length <= 1 && g.status === 'playing') {
      g.status = 'ending';
      gLater(1400, () => finishSnow());
    }
  }

  g.tick = function (dt) {
    if (g.status !== 'playing') return;
    g.elapsed += dt * 1000;
    const D = DIFF[settings.difficulty];
    for (const e of g.entities) {
      if (!e.alive || !e.isBot) continue;
      g.botAcc[e.id] = (g.botAcc[e.id] || 0) + D.snowBotRate * dt;
      if (g.botAcc[e.id] >= 1) { g.botAcc[e.id] = 0; throwSnow(e, null); }
    }
    if (g.status !== 'playing') return;
    if (g.elapsed >= g.maxTime) { finishSnow(); return; }
    g.lastTick += dt * 1000;
    if (g.lastTick >= 100) { g.lastTick = 0; emitTick(frame()); }
  };

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'snow:throw' || g.status !== 'playing') return;
    if (!rateOk(socket, 'snow', 7, 1000)) return;
    let ent;
    if (settings.teamMode) ent = g.entities.find((e) => e.isTeam && e.team === p.team);
    else ent = g.entities.find((e) => e.id === p.id);
    if (ent && ent.alive) throwSnow(ent, p);
  };

  g.action = function (type) {
    if (type === 'snow:end' && (g.status === 'playing' || g.status === 'ending')) finishSnow();
  };

  function finishSnow() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const ranked = g.entities.slice().sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive) return b.hp - a.hp || b.hitDealt - a.hitDealt;
      return g.koOrder.indexOf(b.id) - g.koOrder.indexOf(a.id);
    });
    const pts = [120, 80, 50, 30, 20, 10];
    g.results = ranked.map((e, i) => {
      e.rank = i + 1;
      awardEntity(e, i < pts.length ? pts[i] : 5);
      return {
        rank: i + 1, id: e.id, name: e.name, color: e.color, isTeam: e.isTeam, isBot: e.isBot,
        team: e.team || null, hp: Math.round(e.hp), alive: e.alive, koAt: e.koAt, thrown: e.thrown, hitDealt: e.hitDealt
      };
    });
    emitEvent('snow:finish', { results: g.results });
    broadcastAll();
  }

  const entInfo = (e) => ({ id: e.id, name: e.name, color: e.color, isTeam: e.isTeam, isBot: e.isBot, team: e.team || null });

  g.hostSnapshot = function () {
    return { id: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime, results: g.results, entities: g.entities.map(entInfo) };
  };
  g.playSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    const myId = p ? (settings.teamMode ? 'team-' + p.team : p.id) : null;
    const me = myId ? g.entities.find((e) => e.id === myId) : null;
    return {
      id: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime,
      entities: g.entities.map(entInfo), myId,
      myHp: me ? Math.round(me.hp) : null, myAlive: me ? me.alive : null,
      aliveCount: g.entities.filter((e) => e.alive).length,
      results: g.results ? g.results.slice(0, 8) : null
    };
  };
  return g;
}

/* ─────────── 12. 🎳 볼링 ─────────── */

function createBowling() {
  const g = {
    id: 'bowling', timers: [], status: 'ready', players: [], queue: [], qi: 0,
    current: null, results: null, rollIntervalMs: 3000
  };

  function rollPins(max) {
    if (max === 10) { const r = crypto.randomInt(100); if (r < 12) return 10; }
    const w = []; let sum = 0;
    for (let i = 0; i <= max; i++) { let wt = 1 + Math.pow(i, 0.6); if (i === 0) wt = 0.35; if (i === max) wt = 0.35; w.push(wt); sum += wt; }
    let x = (crypto.randomInt(10000) / 10000) * sum;
    for (let i = 0; i <= max; i++) { x -= w[i]; if (x <= 0) return i; }
    return max;
  }

  g.start = function () {
    clearGameTimers(g);
    const base = buildRaceEntities(4).slice(0, 30);
    const players = [];
    const queue = [];
    for (const e of base) {
      const pl = { ent: e, id: e.id, name: e.name, color: e.color, isTeam: e.isTeam, isBot: e.isBot, team: e.team || null, rolls: [], score: 0 };
      const r1 = rollPins(10);
      if (r1 === 10) {
        pl.rolls = [10]; pl.score = 10;
        queue.push({ playerId: pl.id, roll: 1, pins: 10, standingBefore: 10, standingAfter: 10, strike: true, spare: false, frameTotal: 10 });
      } else {
        const r2 = rollPins(10 - r1);
        pl.rolls = [r1, r2]; pl.score = r1 + r2;
        queue.push({ playerId: pl.id, roll: 1, pins: r1, standingBefore: 10, standingAfter: 10 - r1, strike: false, spare: false, frameTotal: r1 });
        queue.push({ playerId: pl.id, roll: 2, pins: r2, standingBefore: 10 - r1, standingAfter: 10 - r1 - r2, strike: false, spare: r1 + r2 === 10, frameTotal: r1 + r2 });
      }
      players.push(pl);
    }
    g.players = players; g.queue = queue; g.qi = 0; g.current = null; g.results = null; g.status = 'rolling';
    emitEvent('bowling:start', { players: players.map((pl) => ({ id: pl.id, name: pl.name, color: pl.color, isTeam: pl.isTeam })) });
    broadcastAll();
    gLater(900, processNext);
    return true;
  };

  function processNext() {
    if (g.status !== 'rolling') return;
    if (g.qi >= g.queue.length) { finishBowling(); return; }
    const item = g.queue[g.qi++];
    const pl = g.players.find((p) => p.id === item.playerId);
    g.current = {
      ...item, playerId: item.playerId, name: pl.name, color: pl.color, isTeam: pl.isTeam,
      index: g.qi, totalRolls: g.queue.length, rolls: pl.rolls.slice(), score: pl.score
    };
    emitEvent('bowling:roll', g.current);
    broadcastHost();
    gLater(g.rollIntervalMs, () => { processNext(); });
  }

  function finishBowling() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const sorted = g.players.slice().sort((a, b) => b.score - a.score || (b.rolls[0] === 10 ? 1 : 0) - (a.rolls[0] === 10 ? 1 : 0));
    const pts = [100, 70, 50, 30, 20, 10];
    g.results = sorted.map((pl, i) => {
      if (i < pts.length) awardEntity(pl.ent, pts[i]);
      return {
        rank: i + 1, id: pl.id, name: pl.name, color: pl.color, isTeam: pl.isTeam, isBot: pl.isBot,
        team: pl.team, rolls: pl.rolls, score: pl.score,
        strike: pl.rolls[0] === 10, spare: pl.rolls.length === 2 && pl.score === 10
      };
    });
    emitEvent('bowling:finish', { results: g.results });
    broadcastAll();
  }

  g.action = function (type) {
    if (type === 'bowling:end' && g.status === 'rolling') finishBowling();
  };

  g.hostSnapshot = function () {
    return {
      id: 'bowling', status: g.status,
      players: g.players.map((p) => ({ id: p.id, name: p.name, color: p.color, isTeam: p.isTeam })),
      current: g.current, results: g.results,
      progress: { done: Math.min(g.qi, g.queue.length), total: g.queue.length }
    };
  };
  g.playSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    const myEntId = p ? (settings.teamMode ? 'team-' + p.team : p.id) : null;
    const mine = (g.results && myEntId) ? g.results.find((r) => r.id === myEntId) : null;
    return {
      id: 'bowling', status: g.status, playerCount: g.players.length,
      results: g.results ? g.results.slice(0, 8) : null, myResult: mine || null
    };
  };
  return g;
}

/* ───────────────────────── Game factory ───────────────────────── */

function createGame(id) {
  switch (id) {
    case 'rowing': return createRowing();
    case 'lotto': return createLotto();
    case 'ox': return createOx();
    case 'chosung': return createChosung();
    case 'balloon': return createBalloon();
    case 'ten': return createTen();
    case 'color': return createColor();
    case 'racing': return createRacing();
    case 'dog': return createDog();
    case 'kart': return createKart();
    case 'snow': return createSnow();
    case 'bowling': return createBowling();
    default: return createRowing();
  }
}

/* ───────────────────────── Phase control ───────────────────────── */

function stopGame() {
  if (game) { clearGameTimers(game); game = null; }
}

function resetGame() {
  const id = game ? game.id : settings.game;
  stopGame();
  phase = 'lobby'; pausedAt = null;
  game = createGame(id);
  broadcastAll();
}

function applySettings(patch) {
  if (!patch || typeof patch !== 'object') return;
  let structural = false;
  const prev = { ...settings };

  if ('game' in patch && GAME_IDS.has(patch.game) && patch.game !== settings.game) { settings.game = patch.game; structural = true; }
  if ('teamMode' in patch && typeof patch.teamMode === 'boolean' && patch.teamMode !== settings.teamMode) {
    settings.teamMode = patch.teamMode; structural = true;
    if (settings.teamMode) ensureTeams(); else reassignTeams();
  }
  if ('difficulty' in patch && DIFF[patch.difficulty]) settings.difficulty = patch.difficulty;
  if ('participantCount' in patch) {
    const n = clampInt(patch.participantCount, 2, 1000);
    if (n !== settings.participantCount) {
      settings.participantCount = n;
      if (settings.game !== 'lotto' && settings.game !== 'racing') structural = true;
    }
  }
  if ('teamCount' in patch) {
    const n = clampInt(patch.teamCount, 2, 50);
    if (n !== settings.teamCount) { settings.teamCount = n; reassignTeams(); structural = true; }
  }
  if ('drawMode' in patch && ['numbers', 'names', 'joined'].includes(patch.drawMode) && patch.drawMode !== settings.drawMode) {
    settings.drawMode = patch.drawMode;
    structural = structural || settings.game === 'lotto' || settings.game === 'racing';
  }
  if ('namesPool' in patch && typeof patch.namesPool === 'string') {
    const v = patch.namesPool.slice(0, 20000);
    if (v !== settings.namesPool) { settings.namesPool = v; if (settings.game === 'lotto' || settings.game === 'racing') structural = true; }
  }
  if ('drawCount' in patch) {
    const n = clampInt(patch.drawCount, 1, 20);
    if (n !== settings.drawCount) { settings.drawCount = n; if (settings.game === 'lotto') structural = true; }
  }
  if ('prizeCount' in patch) {
    const n = clampInt(patch.prizeCount, 1, 10);
    if (n !== settings.prizeCount) { settings.prizeCount = n; if (settings.game === 'racing') structural = true; }
  }
  if ('danmaku' in patch && typeof patch.danmaku === 'boolean') settings.danmaku = patch.danmaku;
  if ('oxCategory' in patch && ['all', ...Object.keys(OX_CATEGORIES)].includes(patch.oxCategory) && patch.oxCategory !== settings.oxCategory) {
    settings.oxCategory = patch.oxCategory;
    if (settings.game === 'ox') structural = true;
  }
  if ('oxDifficulty' in patch && ['all', '하', '중', '상'].includes(patch.oxDifficulty) && patch.oxDifficulty !== settings.oxDifficulty) {
    settings.oxDifficulty = patch.oxDifficulty;
    if (settings.game === 'ox') structural = true;
  }
  if ('oxShuffle' in patch && typeof patch.oxShuffle === 'boolean' && patch.oxShuffle !== settings.oxShuffle) {
    settings.oxShuffle = patch.oxShuffle;
    if (settings.game === 'ox') structural = true;
  }

  if (structural) {
    stopGame();
    phase = 'lobby'; pausedAt = null;
    game = createGame(settings.game);
  } else if (game && game.refreshPool && phase === 'lobby' && (game.id === 'lotto' || game.id === 'racing')) {
    game.refreshPool();
  }
  broadcastAll();
}

function hostStart() {
  if (phase === 'paused') { hostPause(); return; }
  if (phase === 'playing') return;
  if (!game) game = createGame(settings.game);
  phase = 'playing'; pausedAt = null;
  let ok = true;
  try { ok = game.start ? game.start() : true; } catch (e) { console.error('start error:', e); ok = false; }
  if (ok === false) phase = (game && game.status === 'finished') ? 'finished' : 'lobby';
  broadcastAll();
}

function hostPause() {
  if (phase === 'playing') {
    phase = 'paused'; pausedAt = Date.now();
    pauseGameTimers(game);
    if (game && game.onPause) { try { game.onPause(); } catch (e) { /* ignore */ } }
    emitEvent('paused', { paused: true });
    broadcastAll();
  } else if (phase === 'paused') {
    const ms = Date.now() - pausedAt;
    phase = 'playing'; pausedAt = null;
    if (game && game.onResume) { try { game.onResume(ms); } catch (e) { console.error(e); } }
    resumeGameTimers(game);
    emitEvent('paused', { paused: false });
    broadcastAll();
  }
}

/* ───────────────────────── Socket: /host ───────────────────────── */

hostNsp.on('connection', (socket) => {
  hostSockets.add(socket.id);
  socket.data.rl = {};
  socket.emit('state', hostState());

  socket.on('host:settings', (patch) => {
    if (!rateOk(socket, 'settings', 30, 1000)) return;
    try { applySettings(patch); } catch (e) { console.error('settings error:', e); }
  });
  socket.on('host:start', () => { try { hostStart(); } catch (e) { console.error(e); } });
  socket.on('host:pause', () => { try { hostPause(); } catch (e) { console.error(e); } });
  socket.on('host:reset', () => { try { resetGame(); } catch (e) { console.error(e); } });

  socket.on('host:action', (msg) => {
    if (!msg || !game || !game.action) return;
    if (!rateOk(socket, 'action:' + String(msg.type || ''), 80, 1000)) return;
    try { game.action(String(msg.type || ''), msg.payload || {}, socket); } catch (e) { console.error('host action error:', e); }
  });

  socket.on('host:scoreReset', () => {
    for (const p of participants.values()) p.score = 0;
    broadcastAll();
  });

  socket.on('host:participantsClear', () => {
    participants.clear();
    for (const s of playNsp.sockets.values()) {
      s.data.clientId = null;
      s.emit('kicked');
    }
    if (game && game.refreshPool && phase === 'lobby') game.refreshPool();
    broadcastAll();
  });

  socket.on('host:danmaku', (msg) => {
    if (msg && typeof msg.enabled === 'boolean') { settings.danmaku = msg.enabled; broadcastAll(); }
  });
  socket.on('host:danmakuClear', () => {
    danmakuItems = [];
    hostNsp.emit('danmakuClear');
    broadcastAll();
  });

  socket.on('disconnect', () => { hostSockets.delete(socket.id); });
});

/* ───────────────────────── Socket: /play ───────────────────────── */

playNsp.on('connection', (socket) => {
  socket.data.rl = {};
  socket.emit('state', playState(socket.data.clientId || null));

  socket.on('play:join', (msg, ack) => {
    const reply = (o) => { if (typeof ack === 'function') { try { ack(o); } catch (e) { /* ignore */ } } };
    try {
      const cid = validateClientId(msg && msg.clientId) || ('c-' + crypto.randomBytes(6).toString('hex'));
      let nickname = sanitizeNick(msg && msg.nickname);
      if (!nickname) { reply({ ok: false, error: '닉네임을 입력하세요.' }); return; }

      if (socket.data.clientId && socket.data.clientId !== cid) {
        const oldP = participants.get(socket.data.clientId);
        if (oldP && oldP.socketId === socket.id) oldP.connected = false;
      }
      let p = participants.get(cid);
      if (!p) {
        nickname = uniqueNickname(nickname, cid);
        p = {
          id: cid, nickname, team: null, score: 0,
          color: PALETTE[participants.size % PALETTE.length],
          socketId: socket.id, connected: true, joinedAt: Date.now()
        };
        participants.set(cid, p);
      } else {
        if (p.nickname !== nickname) p.nickname = uniqueNickname(nickname, cid);
        p.socketId = socket.id; p.connected = true;
      }
      if (settings.teamMode) {
        let t = Number(msg && msg.team);
        if (!(Number.isInteger(t) && t >= 1 && t <= settings.teamCount)) {
          t = (Number.isInteger(p.team) && p.team >= 1 && p.team <= settings.teamCount) ? p.team : pickTeam();
        }
        p.team = t;
      } else {
        p.team = null;
      }
      socket.data.clientId = cid;
      if (game && game.onJoin) { try { game.onJoin(p); } catch (e) { /* ignore */ } }
      if (game && game.refreshPool && phase === 'lobby') game.refreshPool();
      reply({ ok: true, clientId: cid, nickname: p.nickname, team: p.team });
      broadcastAll();
    } catch (e) {
      console.error('join error:', e);
      reply({ ok: false, error: '입장 중 오류가 발생했습니다.' });
    }
  });

  socket.on('play:action', (msg) => {
    if (!msg) return;
    const cid = socket.data.clientId;
    const p = cid ? participants.get(cid) : null;
    if (!p || !game || !game.playAction) return;
    try { game.playAction(String(msg.type || ''), msg.payload || {}, p, socket); } catch (e) { console.error('play action error:', e); }
  });

  socket.on('play:danmaku', (msg) => {
    const cid = socket.data.clientId;
    const p = cid ? participants.get(cid) : null;
    if (!p || !settings.danmaku) return;
    if (!rateOk(socket, 'danmaku', 1, 650)) return;
    let text = String((msg && msg.text) || '').replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 60);
    if (!text) return;
    danmakuItems.push({ id: ++danmakuSeq, text, nickname: p.nickname, color: p.color, ts: Date.now() });
    if (danmakuItems.length > 80) danmakuItems.shift();
    hostNsp.emit('danmaku', { id: danmakuSeq, text, nickname: p.nickname, color: p.color, ts: Date.now() });
    playNsp.emit('danmaku', { id: danmakuSeq, text, nickname: p.nickname, color: p.color, ts: Date.now() });
  });

  socket.on('disconnect', () => {
    const cid = socket.data.clientId;
    if (cid) {
      const p = participants.get(cid);
      if (p && p.socketId === socket.id) { p.connected = false; broadcastAll(); }
    }
  });
});

/* ───────────────────────── Boot ───────────────────────── */

game = createGame(settings.game);

let lastTickAt = Date.now();
setInterval(() => {
  const t = Date.now();
  let dt = (t - lastTickAt) / 1000;
  lastTickAt = t;
  if (dt > 0.25) dt = 0.25;
  if (phase !== 'playing' || !game || !game.tick) return;
  try { game.tick(dt); } catch (e) { console.error('tick error:', e); }
}, 50);

server.listen(PORT, () => {
  console.log('🎮 QR 레크리에이션 서버 시작: http://localhost:' + PORT);
  console.log('   무대/관리자: /host   관객: /play');
});

module.exports = { app, server, io };
