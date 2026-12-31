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
/** 선택적 호스트 보호 키 — 설정된 경우에만 /host HTTP + /host 소켓을 보호한다. */
const HOST_KEY = String(process.env.HOST_KEY || '').trim();
const HOST_COOKIE = 'qrr_host';
const HOST_TOKEN = HOST_KEY ? crypto.createHash('sha256').update('qrr-host:' + HOST_KEY).digest('hex') : '';
/** 끊긴 참가자의 재접속 유예 시간(ms) — 지나면 명단에서 정리 */
const DISCONNECT_GRACE_MS = Math.max(5000, parseInt(process.env.DISCONNECT_GRACE_MS || '90000', 10) || 90000);

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  // H1 & M5: 모바일 순간 지연·네트워크 흔들림에 견디고, 메시지 상한을 축소
  pingInterval: 20000,
  pingTimeout: 25000,
  maxHttpBufferSize: 32768
});
const hostNsp = io.of('/host');
const playNsp = io.of('/play');

/* ───────────────────────── Static routes ───────────────────────── */

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}
function hostKeyFromRequest(req) {
  const q = req && req.query ? req.query.key : null;
  if (q != null && String(q) === HOST_KEY) return true;
  const cookies = parseCookies(req && req.headers ? req.headers.cookie : '');
  return !!(cookies[HOST_COOKIE] && cookies[HOST_COOKIE] === HOST_TOKEN);
}
function hostSocketAuthorized(socket) {
  if (!HOST_KEY) return true;
  const auth = socket.handshake && socket.handshake.auth ? socket.handshake.auth.key : null;
  const q = socket.handshake && socket.handshake.query ? socket.handshake.query.key : null;
  if (auth != null && String(auth) === HOST_KEY) return true;
  if (q != null && String(q) === HOST_KEY) return true;
  const cookies = parseCookies(socket.handshake && socket.handshake.headers ? socket.handshake.headers.cookie : '');
  return !!(cookies[HOST_COOKIE] && cookies[HOST_COOKIE] === HOST_TOKEN);
}

const FONT_LINKS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Noto+Sans+KR:wght@400;500;700;900&display=swap">';
const EMBLEM_HTML = '<svg class="emblem" viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M20 2.5 35.2 11.2v17.6L20 37.5 4.8 28.8V11.2L20 2.5Z" stroke="url(#eg1)" stroke-width="2"/><path d="M21.6 10.5 13 21.4h5.6L18.4 29.5 27 18.6h-5.6l.2-8.1Z" fill="url(#eg1)"/><defs><linearGradient id="eg1" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse"><stop stop-color="#00F0FF"/><stop offset="1" stop-color="#8B5CF6"/></linearGradient></defs></svg>';

const LANDING_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#05070D">
<title>QR 레크리에이션 — 사이버 e스포츠 HUD</title>${FONT_LINKS}
<style>
*{box-sizing:border-box}html,body{min-height:100%}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#05070D;color:#F8FAFC;font-family:"Pretendard Variable","Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;position:relative;overflow:hidden;-webkit-font-smoothing:antialiased}
body::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(680px 420px at 86% -8%,rgba(139,92,246,.28),transparent 62%),radial-gradient(620px 460px at -6% 108%,rgba(0,240,255,.18),transparent 58%),repeating-linear-gradient(rgba(0,240,255,.05) 1px,transparent 1px 44px),repeating-linear-gradient(90deg,rgba(0,240,255,.05) 1px,transparent 1px 44px);-webkit-mask-image:radial-gradient(ellipse 85% 80% at 50% 45%,#000 25%,transparent 85%);mask-image:radial-gradient(ellipse 85% 80% at 50% 45%,#000 25%,transparent 85%)}
.card{position:relative;width:min(440px,94vw);background:rgba(14,20,36,.78);border:1px solid rgba(0,240,255,.24);border-radius:22px;padding:30px 26px 26px;text-align:center;box-shadow:0 0 70px -26px rgba(0,240,255,.6),0 34px 70px -34px rgba(0,0,0,.95),inset 0 1px 0 rgba(0,240,255,.12);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.card::before,.card::after{content:"";position:absolute;width:26px;height:26px;pointer-events:none;opacity:.85}
.card::before{left:-1px;top:-1px;border-left:2px solid #00F0FF;border-top:2px solid #00F0FF;border-top-left-radius:22px}
.card::after{right:-1px;bottom:-1px;border-right:2px solid #8B5CF6;border-bottom:2px solid #8B5CF6;border-bottom-right-radius:22px}
.emblem{width:74px;height:74px;filter:drop-shadow(0 0 18px rgba(0,240,255,.65));margin-bottom:6px}
.kicker{font-family:"Space Grotesk",sans-serif;font-size:11px;letter-spacing:.24em;color:#7DF3FF;text-transform:uppercase;margin:0 0 6px}
h1{font-family:"Space Grotesk","Noto Sans KR",sans-serif;font-size:26px;font-weight:700;letter-spacing:.01em;margin:0 0 10px;background:linear-gradient(100deg,#F8FAFC 20%,#67E8F9 68%,#C4B5FD 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
p{color:#94A3B8;margin:0 0 22px;line-height:1.6;font-size:14.5px;font-weight:600}
p b{color:#CBD5E1}
a{display:flex;align-items:center;justify-content:center;gap:10px;text-decoration:none;padding:16px;border-radius:14px;font-weight:800;font-size:17px;margin-top:12px;transition:transform .08s ease,filter .15s ease,box-shadow .15s ease;letter-spacing:.01em}
a:active{transform:scale(.985)}
a svg{width:19px;height:19px;flex:0 0 auto}
.play{background:linear-gradient(135deg,#00C8E0,#7C3AED);color:#fff;border:1px solid rgba(0,240,255,.55);box-shadow:0 14px 34px -14px rgba(0,240,255,.85),inset 0 1px 0 rgba(255,255,255,.25)}
.play:hover{filter:brightness(1.1);box-shadow:0 0 30px -6px rgba(0,240,255,.7)}
.host{background:rgba(20,28,50,.82);color:#E2E8F0;border:1px solid rgba(0,240,255,.28)}
.host:hover{border-color:rgba(0,240,255,.6);box-shadow:0 0 24px -10px rgba(0,240,255,.6)}
small{display:block;margin-top:18px;color:#64748B;font-size:12px;letter-spacing:.02em}
</style></head><body>
<div class="card">${EMBLEM_HTML}
<p class="kicker">Cyber Esports HUD</p>
<h1>QR 레크리에이션</h1>
<p>행사·축제·워크숍용 <b>실시간 무대 게임</b><br>관객은 아래 버튼으로 참여하세요</p>
<a class="play" href="/play"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>관객으로 참여하기</a>
<a class="host" href="/host"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>진행자 / 무대 전광판</a>
<small>진행자 화면은 행사 진행자만 사용하세요</small></div></body></html>`;

app.get('/', (req, res) => { res.type('html').send(LANDING_HTML); });
app.get('/host', (req, res) => {
  if (!HOST_KEY) return res.sendFile(path.join(__dirname, 'public', 'host.html'));
  if (hostKeyFromRequest(req)) {
    res.setHeader('Set-Cookie', HOST_COOKIE + '=' + HOST_TOKEN + '; Path=/; HttpOnly; SameSite=Lax');
    return res.sendFile(path.join(__dirname, 'public', 'host.html'));
  }
  res.status(403).type('html').send(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#05070D"><title>진행자 인증 — QR 레크리에이션</title>${FONT_LINKS}
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#05070D;color:#F8FAFC;font-family:"Pretendard Variable","Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;position:relative;overflow:hidden}
body::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(620px 420px at 88% -6%,rgba(139,92,246,.26),transparent 62%),radial-gradient(560px 420px at -8% 108%,rgba(0,240,255,.16),transparent 58%),repeating-linear-gradient(rgba(0,240,255,.05) 1px,transparent 1px 44px),repeating-linear-gradient(90deg,rgba(0,240,255,.05) 1px,transparent 1px 44px);-webkit-mask-image:radial-gradient(ellipse 85% 80% at 50% 45%,#000 25%,transparent 85%);mask-image:radial-gradient(ellipse 85% 80% at 50% 45%,#000 25%,transparent 85%)}
.card{position:relative;width:min(400px,94vw);background:rgba(14,20,36,.8);border:1px solid rgba(0,240,255,.26);border-radius:22px;padding:28px 24px 24px;text-align:center;box-shadow:0 0 60px -24px rgba(0,240,255,.55),0 30px 70px -34px rgba(0,0,0,.95);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.lock{width:58px;height:58px;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;border-radius:16px;background:linear-gradient(160deg,rgba(0,240,255,.16),rgba(139,92,246,.2));border:1px solid rgba(0,240,255,.45);color:#00F0FF;filter:drop-shadow(0 0 14px rgba(0,240,255,.55))}
.lock svg{width:28px;height:28px}
.kicker{font-family:"Space Grotesk",sans-serif;font-size:10.5px;letter-spacing:.24em;color:#7DF3FF;margin:0 0 4px;text-transform:uppercase}
h2{font-family:"Space Grotesk","Noto Sans KR",sans-serif;font-size:22px;font-weight:700;margin:0 0 6px}
p{color:#94A3B8;margin:0 0 6px;font-size:14px;font-weight:600}
input{width:100%;box-sizing:border-box;padding:13px 14px;border-radius:12px;border:1px solid rgba(0,240,255,.25);background:rgba(6,10,20,.92);color:#fff;font-size:16px;font-weight:700;margin:14px 0 12px;outline:none;font-family:inherit;text-align:center;letter-spacing:.08em}
input:focus{border-color:#00F0FF;box-shadow:0 0 0 4px rgba(0,240,255,.16)}
button{width:100%;padding:13px;border:1px solid rgba(0,240,255,.55);border-radius:12px;background:linear-gradient(135deg,#00C8E0,#7C3AED);color:#fff;font-weight:800;font-size:16px;font-family:inherit;letter-spacing:.02em;box-shadow:0 10px 26px -12px rgba(0,240,255,.85)}
button:active{transform:scale(.985)}
</style></head>
<body><form class="card" method="get" action="/host"><div class="lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div><p class="kicker">Host Access</p><h2>진행자 인증</h2><p>호스트 키를 입력하세요</p><input name="key" type="password" autocomplete="off" autofocus placeholder="HOST_KEY"><button type="submit">입장</button></form></body></html>`);
});
app.get('/play', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/healthz', (req, res) => {
  const sims = countSims();
  res.json({ ok: true, phase, game: settings.game, participants: participants.size, connected: connectedCount(), sims, real: participants.size - sims, uptime: Math.round(process.uptime()) });
});

/* ───────────────────────── Constants ───────────────────────── */

const GAMES = [
  { id: 'rowing', emoji: '🚣', name: '조정 광클 배틀', desc: '관객 광클로 100m 조정 레이스! 빠른 손가락이 이긴다' },
  { id: 'lotto', emoji: '🎲', name: '로또 추첨기', desc: '유리 믹서에서 공이 뽑혀 챔버로 상승! 번호·이름·참여자 추첨' },
  { id: 'ox', emoji: '⭕', name: 'OX 퀴즈', desc: '넌센스·역사·상식 30문항! 10초 타이머·누적 점수 OX 퀴즈' },
  { id: 'chosung', emoji: '🔤', name: '초성 퀴즈', desc: '300문항(5장르·3난이도)! 10초 타이머·속도 순위 100점 누적 초성 퀴즈' },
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
  oxShuffle: false,     // false = 기본 순서, true = 섞기
  csGenre: 'all',       // all | food | city | movie | country | celebrity
  csDifficulty: 'all',  // all | easy | medium | hard
  csShuffle: false,     // false = 기본 순서, true = 섞기
  csTimeSec: 10         // 초성 퀴즈 제한 시간(초) — 기본 10초, 0초가 되면 제출 자동 마감
};

const participants = new Map(); // clientId -> { id, nickname, team, score, color, socketId, connected, joinedAt }
let phase = 'lobby';            // lobby | playing | paused | finished
let pausedAt = null;
let game = null;
let danmakuItems = [];
let danmakuSeq = 0;
const hostSockets = new Set();
/** 연습 모드(가상 관객) 상태 — isSim 참가자는 /play 소켓 없이 서버가 대신 플레이한다 */
let simNameSeq = 0;
let simIdSeq = 0;
let simTotal = 0;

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
/** 현재 연결된(connected === true) 참가자 수 — 유령 참가자는 게임 집계에서 제외 */
function connectedCount() {
  let n = 0;
  for (const p of participants.values()) if (p.connected) n++;
  return n;
}
/** 연결된 참가자만 정렬된 목록 */
function sortedConnectedParticipants() {
  return sortedParticipants().filter((p) => p.connected);
}
function playerSocket(clientId) {
  const p = clientId ? participants.get(clientId) : null;
  if (!p || !p.socketId) return null;
  const s = playNsp.sockets.get(p.socketId);
  return s && s.connected ? s : null;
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
  for (const p of sortedConnectedParticipants()) {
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
    const list = sortedConnectedParticipants().map((p) => p.nickname);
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

/* ───────────────────────── Practice mode (simulated audience) ───────────────────────── */

function countSims() {
  let n = 0;
  for (const p of participants.values()) if (p.isSim) n++;
  return n;
}
/** 실제로 접속 중인(비-가상) 참가자 수 */
function realConnectedCount() {
  let n = 0;
  for (const p of participants.values()) if (!p.isSim && p.connected) n++;
  return n;
}
function isSimId(id) {
  const p = participants.get(id);
  return !!(p && p.isSim);
}
/** 가상 관객의 개인별 탭/호출 속도 — id 해시로 자연스럽게 편차를 준다 */
function simRateFor(p, min, max) { return min + (max - min) * idFrac(p.id); }
/** 팀 모드에서 팀별 가상 관객 합산 속도 (cap 으로 상한) */
function computeSimTeamRates(min, max, cap) {
  const rates = {};
  for (const p of participants.values()) {
    if (!p.isSim || p.team == null) continue;
    rates[p.team] = (rates[p.team] || 0) + simRateFor(p, min, max);
  }
  if (cap) for (const k of Object.keys(rates)) { if (rates[k] > cap) rates[k] = cap; }
  return rates;
}
function simTeamMembers() {
  const map = {};
  for (const p of participants.values()) {
    if (!p.isSim || p.team == null) continue;
    (map[p.team] || (map[p.team] = [])).push(p);
  }
  return map;
}

/** /host 전용 — 가상 관객 추가 (전체 참가자 1,000명 상한) */
function addSimParticipants(requested) {
  const want = Math.max(0, Math.min(1000, Math.floor(Number(requested) || 0)));
  if (want <= 0) { toastHost('추가할 가상 관객 수가 올바르지 않습니다.', 'warn'); return 0; }
  const room = Math.max(0, 1000 - participants.size);
  const add = Math.min(want, room);
  if (add <= 0) { toastHost('전체 참가자 상한(1,000명)에 도달해 가상 관객을 더 추가할 수 없습니다.', 'warn'); return 0; }
  const added = [];
  const base = Date.now();
  for (let i = 0; i < add; i++) {
    simIdSeq++;
    const id = 'sim-' + simIdSeq + '-' + crypto.randomBytes(3).toString('hex');
    simNameSeq++;
    const nickname = uniqueNickname('가상' + String(simNameSeq).padStart(3, '0'), id);
    const p = {
      id, nickname, team: null, score: 0,
      color: PALETTE[participants.size % PALETTE.length],
      socketId: null, connected: true, joinedAt: base + i, disconnectedAt: null, _ghostTimer: null,
      isSim: true
    };
    if (settings.teamMode) p.team = pickTeam();
    participants.set(id, p);
    added.push(p);
  }
  simTotal = countSims();
  if (add < want) toastHost('전체 참가자 상한(1,000명)에 맞춰 ' + add + '명만 추가했습니다.', 'warn');
  if (game) {
    if (game.simOnAdd) { try { game.simOnAdd(added); } catch (e) { console.error('sim add error:', e); } }
    if (game.refreshPool && phase === 'lobby') { try { game.refreshPool(); } catch (e) { /* ignore */ } }
  }
  broadcastAll();
  return add;
}

/** /host 전용 — 가상 관객만 즉시 제거 (실제 접속 관객은 유지) */
function clearSimParticipants() {
  const sims = [...participants.values()].filter((p) => p.isSim);
  if (!sims.length) { toastHost('비울 가상 관객이 없습니다.', 'info'); return 0; }
  const ids = new Set(sims.map((p) => p.id));
  const nicks = new Set(sims.map((p) => p.nickname));
  for (const p of sims) {
    if (p._ghostTimer) { clearTimeout(p._ghostTimer); p._ghostTimer = null; }
    participants.delete(p.id);
  }
  simNameSeq = 0;
  simTotal = 0;
  let resetNeeded = false;
  if (game && game.simPurge) { try { resetNeeded = !!game.simPurge(ids, nicks); } catch (e) { console.error('sim clear error:', e); } }
  if (resetNeeded) { resetGame(); return sims.length; }
  broadcastAll();
  return sims.length;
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
  const sorted = sortedParticipants();
  return {
    phase,
    paused: phase === 'paused',
    settings: { ...settings },
    games: GAMES,
    counts: { real: realConnectedCount(), sim: countSims(), total: participants.size },
    participants: sorted.map((p) => ({
      id: p.id, nickname: p.nickname, team: p.team, score: p.score, color: p.color, connected: p.connected, isSim: !!p.isSim
    })),
    scores: sorted.slice(0, 100).map((p) => ({ id: p.id, nickname: p.nickname, score: p.score, team: p.team, color: p.color, connected: p.connected, isSim: !!p.isSim })),
    teamScores: settings.teamMode ? teamScores() : [],
    danmaku: { enabled: settings.danmaku, items: danmakuItems.slice(-40) },
    hostCount: hostSockets.size,
    game: game ? game.hostSnapshot() : null,
    serverNow: Date.now()
  };
}

/**
 * C1: play 공통 스냅샷 컨텍스트 — 방송 1회당 딱 1번만 계산한다.
 * 이전에는 소켓마다 playState()를 새로 계산해 O(N² log N)이었다.
 */
function buildPlayContext() {
  const sorted = sortedParticipants();
  const rankMap = new Map();
  for (let i = 0; i < sorted.length; i++) rankMap.set(sorted[i].id, i + 1);
  let connected = 0;
  for (let i = 0; i < sorted.length; i++) if (sorted[i].connected) connected++;
  const current = GAMES.find((g) => g.id === settings.game) || GAMES[0];
  const common = {
    phase,
    paused: phase === 'paused',
    settings: {
      game: settings.game, teamMode: settings.teamMode, difficulty: settings.difficulty,
      teamCount: settings.teamCount, participantCount: settings.participantCount,
      drawMode: settings.drawMode, drawCount: settings.drawCount, prizeCount: settings.prizeCount
    },
    currentGame: current,
    topScores: sorted.slice(0, 5).map((x) => ({ nickname: x.nickname, score: x.score, team: x.team, color: x.color })),
    teamScores: settings.teamMode ? teamScores().slice(0, 8) : [],
    game: game ? game.playSnapshot() : null,
    danmakuEnabled: settings.danmaku,
    joinedCount: connected,
    serverNow: Date.now()
  };
  return { sorted, rankMap, connected, common };
}

/** 개인화 정보(내 점수/등수 + 게임별 내 상태) — 가벼운 `me` 이벤트로만 전송 */
function buildMePayload(ctx, clientId) {
  const p = clientId ? participants.get(clientId) : null;
  if (!p) return { me: null, game: null };
  const rank = ctx.rankMap.get(p.id) || null;
  let meGame = null;
  if (game && typeof game.meSnapshot === 'function') { try { meGame = game.meSnapshot(clientId, ctx); } catch (e) { meGame = null; } }
  return {
    me: { id: p.id, nickname: p.nickname, team: p.team, score: p.score, color: p.color, rank },
    game: meGame
  };
}

let playStateSeq = 0;
function broadcastPlayNow() {
  const ctx = buildPlayContext();
  const seq = ++playStateSeq;
  playNsp.emit('state', ctx.common);
  for (const socket of playNsp.sockets.values()) {
    try {
      const payload = buildMePayload(ctx, socket.data.clientId || null);
      payload.seq = seq;
      socket.emit('me', payload);
    } catch (e) { /* ignore */ }
  }
}
function sendStateToSocket(socket) {
  try {
    const ctx = buildPlayContext();
    const seq = ++playStateSeq;
    socket.emit('state', ctx.common);
    const payload = buildMePayload(ctx, socket.data.clientId || null);
    payload.seq = seq;
    socket.emit('me', payload);
  } catch (e) { /* ignore */ }
}

function broadcastHost() { hostNsp.emit('state', hostState()); }
let hostBcTimer = null;
function broadcastHostThrottled(ms) {
  if (hostBcTimer) return;
  hostBcTimer = setTimeout(() => { hostBcTimer = null; try { broadcastHost(); } catch (e) { /* ignore */ } }, ms || 250);
}
let playBcTimer = null;
/** C1: 입장/퇴장 등 빈번한 상태 변화를 300ms 코얼레싱해 1,000회 방송 → 수 회로 줄인다 */
function broadcastAllThrottled(ms) {
  if (playBcTimer) return;
  playBcTimer = setTimeout(() => {
    playBcTimer = null;
    try { broadcastHost(); } catch (e) { /* ignore */ }
    try { broadcastPlayNow(); } catch (e) { /* ignore */ }
  }, ms || 300);
}
function broadcastAll() { broadcastHost(); broadcastPlayNow(); }
function broadcastPlay() { broadcastPlayNow(); }

/** 공통 경량 tick — 관객에게는 volatile(느린 소켓 자동 drop) */
function emitTick(obj) { hostNsp.emit('tick', obj); playNsp.volatile.emit('tick', obj); }
function hostTick(obj) { hostNsp.emit('tick', obj); }
function hostTickFull(obj) { hostNsp.emit('tick:full', obj); }
function playTick(obj) { playNsp.volatile.emit('tick', obj); }
function playMeTick(socket, obj) { if (socket && socket.connected) { try { socket.volatile.emit('me:tick', obj); } catch (e) { /* ignore */ } } }

function emitEvent(name, data, toPlay, playData) {
  hostNsp.emit('event', { name, data });
  if (toPlay !== false) playNsp.emit('event', { name, data: playData !== undefined ? playData : data });
}
function emitEventToPlayer(clientId, name, data) {
  const s = playerSocket(clientId);
  if (s) { try { s.emit('event', { name, data }); } catch (e) { /* ignore */ } return true; }
  return false;
}

/* C3: 전역 탄막 토큰 버킷 — 버스트 12건 + 초당 20건 보충(1,000명이 동시에 보내도 폭주하지 않음) */
const danmakuBucket = { tokens: 12, cap: 12, ratePerSec: 20, last: Date.now() };
function takeDanmakuToken() {
  const t = Date.now();
  const elapsed = (t - danmakuBucket.last) / 1000;
  if (elapsed > 0) {
    danmakuBucket.tokens = Math.min(danmakuBucket.cap, danmakuBucket.tokens + elapsed * danmakuBucket.ratePerSec);
    danmakuBucket.last = t;
  }
  if (danmakuBucket.tokens < 1) return false;
  danmakuBucket.tokens -= 1;
  return true;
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
    racers: [], results: null, maxV: 3.5, tapPower: 0.34, botRate: [9, 12], botAcc: {}, _simAcc: {},
    _racerMap: new Map(), _resultMap: new Map(), _rankMap: new Map(), _top: [], _rankedIds: [],
    _lastHostFull: 0, _lastPlayTick: 0, _lastMeTick: 0, _lastStandings: 0
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    g.maxV = D.rowMaxV;
    g.tapPower = g.maxV * 0.097; // equilibrium speed at ~10.3 taps/s hits the cap
    g.botRate = D.rowBot;
    g.racers = buildRaceEntities(10).map((r) => ({ ...r, progress: 0, v: 0, finishTime: null, taps: 0, rank: null }));
    g._racerMap = new Map(g.racers.map((r) => [r.id, r]));
    g._resultMap = new Map(); g._rankMap = new Map(); g._top = [];
    g._rankedIds = g.racers.map((r) => r.id);
    g._lastHostFull = 0; g._lastPlayTick = 0; g._lastMeTick = 0; g._lastStandings = 0;
    g.botAcc = {}; g._simAcc = {};
    g.countdown = 3.2; g.elapsed = 0; g.zoom = false; g.results = null; g.status = 'countdown';
    return true;
  };

  function racerIdForClient(clientId) {
    const p = clientId ? participants.get(clientId) : null;
    if (!p) return null;
    return settings.teamMode ? 'team-' + p.team : p.id;
  }

  function applyTap(r) {
    if (!r || r.finishTime != null) return;
    r.v = Math.min(g.maxV, r.v + g.tapPower);
    r.taps++;
  }
  g.applyTap = applyTap;

  function refreshStandings() {
    const ranked = g.racers.slice().sort((a, b) => {
      const fa = a.finishTime == null ? Infinity : a.finishTime;
      const fb = b.finishTime == null ? Infinity : b.finishTime;
      if (fa !== fb) return fa - fb;
      return b.progress - a.progress;
    });
    g._rankedIds = ranked.map((r) => r.id);
    g._rankMap = new Map();
    for (let i = 0; i < ranked.length; i++) g._rankMap.set(ranked[i].id, i + 1);
    g._top = ranked.slice(0, 5).map((r) => [r.id, round2(r.progress), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.taps]);
  }

  /** C2: 20fps 전원 배열 틱 제거 — 호스트 전용 전체 배열은 10fps 이하, 관객은 경량 요약(4Hz) + 개인 진행(5Hz) */
  function pushTicks() {
    const now = Date.now();
    if (now - g._lastHostFull >= 100) {
      g._lastHostFull = now;
      hostTickFull({
        t: 'rowing', status: g.status,
        countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
        elapsed: Math.round(g.elapsed), zoom: g.zoom,
        racers: g.racers.map((r) => [r.id, round2(r.progress), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.taps])
      });
    }
    if (now - g._lastStandings >= 200) { g._lastStandings = now; refreshStandings(); }
    if (now - g._lastPlayTick >= 250) {
      g._lastPlayTick = now;
      playTick({
        t: 'rowing', status: g.status,
        countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
        elapsed: Math.round(g.elapsed), zoom: g.zoom, total: g.racers.length, top: g._top
      });
    }
    if (now - g._lastMeTick >= 200) {
      g._lastMeTick = now;
      for (const socket of playNsp.sockets.values()) {
        const cid = socket.data.clientId;
        if (!cid) continue;
        const r = g._racerMap.get(racerIdForClient(cid));
        if (!r) continue;
        playMeTick(socket, {
          t: 'rowing', p: round2(r.progress), v: round2(r.v),
          ft: r.finishTime == null ? null : Math.round(r.finishTime),
          rank: g._rankMap.get(r.id) || null, taps: r.taps, total: g.racers.length, zoom: g.zoom
        });
      }
    }
  }

  g.tick = function (dt) {
    if (g.status === 'countdown') {
      g.countdown -= dt;
      if (g.countdown <= 0) { g.countdown = 0; g.status = 'racing'; g.elapsed = 0; emitEvent('rowing:go', {}); }
      pushTicks();
      return;
    }
    if (g.status !== 'racing') return;
    g.elapsed += dt * 1000;
    let finished = 0;
    const teamRates = simTotal > 0 && settings.teamMode ? computeSimTeamRates(6.0, 9.0, 10.2) : null;
    for (const r of g.racers) {
      if (r.finishTime != null) { finished++; continue; }
      if (r.isBot) {
        const rate = g.botRate[0] + (g.botRate[1] - g.botRate[0]) * idFrac(r.id);
        let acc = (g.botAcc[r.id] || 0) + rate * dt;
        let whole = Math.floor(acc);
        g.botAcc[r.id] = acc - whole;
        while (whole-- > 0) applyTap(r);
      } else if (simTotal > 0) {
        // 연습 모드: 가상 관객이 자기 배(또는 소속 팀 배)를 자동으로 젓는다 — 중복 봇을 만들지 않고 같은 racer 를 구동
        let rate = 0;
        if (teamRates) rate = teamRates[r.team] || 0;
        else { const sp = participants.get(r.id); if (sp && sp.isSim) rate = simRateFor(sp, 6.0, 9.0); }
        if (rate > 0) {
          let acc = (g._simAcc[r.id] || 0) + rate * dt;
          let whole = Math.floor(acc);
          g._simAcc[r.id] = acc - whole;
          while (whole-- > 0) applyTap(r);
        }
      }
      r.v *= Math.exp(-dt / 0.9);
      r.progress += r.v * dt;
      if (r.progress >= 100) {
        r.progress = 100;
        r.finishTime = g.elapsed;
        finished++;
      }
    }
    g.zoom = g.elapsed >= 5000;
    if (finished >= g.racers.length || g.elapsed > 150000) { finishRace('rowing'); return; }
    pushTicks();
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
        rank: i + 1, id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot, isSim: isSimId(r.id),
        finishTime: r.finishTime == null ? null : Math.round(r.finishTime),
        progress: Math.round(r.progress * 10) / 10, taps: r.taps
      };
    });
    g._resultMap = new Map(g.results.map((r) => [r.id, r]));
    refreshStandings();
    phase = 'finished'; pausedAt = null;
    clearGameTimers(g);
    // H2: 호스트에는 전체 결과, 관객에게는 상위 10위만(내 기록은 me로 따로 전달)
    emitEvent(kind + ':finish', { results: g.results, total: g.results.length }, true, { results: g.results.slice(0, 10), total: g.results.length });
    broadcastAll();
  }
  g.finishRace = finishRace;

  g.playAction = function (type, payload, p, socket) {
    if (g.status !== 'racing') return;
    if (type === 'row') {
      if (!rateOk(socket, 'row', 25, 1000)) return;
      const r = g._racerMap.get(settings.teamMode ? 'team-' + p.team : p.id);
      if (r) applyTap(r);
    }
  };

  g.action = function (type, payload) {
    if (type === 'row') {
      if (g.status !== 'racing') { toastHost('레이스 중에만 젓기를 사용할 수 있습니다.', 'warn'); return; }
      let r = payload && payload.racerId ? g._racerMap.get(payload.racerId) : null;
      if (!r) r = g._racerMap.get(g._rankedIds[0]) || g.racers[0];
      if (r) applyTap(r);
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
  /** 공통(전원 동일) 스냅샷 — 결과는 상위 10위까지만(H2) */
  g.playSnapshot = function () {
    return {
      id: 'rowing', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed),
      zoom: g.zoom, total: g.racers.length,
      results: g.results ? g.results.slice(0, 10) : null,
      resultsTotal: g.results ? g.results.length : 0
    };
  };
  /** 개인화 스냅샷 — me 이벤트로만 전송 */
  g.meSnapshot = function (clientId) {
    const rid = racerIdForClient(clientId);
    const r = rid ? g._racerMap.get(rid) : null;
    return {
      myRacerId: rid,
      myRacer: r ? { p: round2(r.progress), v: round2(r.v), ft: r.finishTime == null ? null : Math.round(r.finishTime), taps: r.taps, rank: g._rankMap.get(r.id) || null } : null,
      myResult: rid ? (g._resultMap.get(rid) || null) : null
    };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 배와 결과를 제거하고, 남은 배가 없으면 게임을 로비로 되돌린다 */
  g.simPurge = function (simIds) {
    let resetNeeded = false;
    g._simAcc = {};
    if (Array.isArray(g.racers) && g.racers.length) {
      const before = g.racers.length;
      g.racers = g.racers.filter((r) => !simIds.has(r.id));
      if (g.racers.length !== before) {
        g._racerMap = new Map(g.racers.map((r) => [r.id, r]));
        g._rankedIds = g._rankedIds.filter((id) => g._racerMap.has(id));
        if (g.racers.length === 0) {
          if (g.status === 'countdown' || g.status === 'racing') resetNeeded = true;
        } else {
          refreshStandings();
        }
      }
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      if (filtered.length === 0) resetNeeded = true;
      g.results = filtered;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
      refreshStandings();
    }
    return resetNeeded;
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

  /** 연습 모드: 가상 관객 비우기 — 추첨 풀·남은 후보·뽑힌 공에서 가상 관객 제거 */
  g.simPurge = function (simIds, simNicks) {
    const drop = (label) => !!(simNicks && simNicks.has(label));
    if (g.status === 'ready') { g.refreshPool(); return false; }
    g.pool = (g.pool || []).filter((e) => !drop(e.label));
    g.remaining = (g.remaining || []).filter((e) => !drop(e.label));
    g.drawn = (g.drawn || []).filter((e) => !drop(e.label)).map((e, i) => ({ ...e, order: i + 1 }));
    g.seq = g.drawn.length;
    g.lastDrawn = g.drawn.length ? g.drawn[g.drawn.length - 1] : null;
    return false;
  };
  return g;
}

/* ─────────── 3. ⭕ OX 퀴즈 (30문항 · 10초 타이머 · 누적 점수) ─────────── */

const OX_CATEGORIES = { nonsense: '넌센스', history: '역사', general: '상식' };
const OX_DIFF_POINTS = { '하': 1, '중': 2, '상': 3 };
const OX_TIME_MS = 10000;
/** C4: 마지막 순간 응답이 루프 지연/네트워크 지연으로 버려지지 않도록 두는 그레이스 윈도우(ms) */
const OX_GRACE_MS = 500;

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
    points: 0, isCustom: false, timeLimitMs: OX_TIME_MS, endsAt: null, acceptUntil: null, openedAt: null,
    responses: {}, tally: null, correctCount: 0,
    history: [], results: null, tickAcc: 0, _lastPlayTick: 0,
    _simPlan: [], _simPtr: 0
  };

  function resetCurrentFields() {
    g.question = ''; g.answer = ''; g.explain = ''; g.difficulty = ''; g.category = ''; g.categoryName = '';
    g.points = 0; g.isCustom = false; g.timeLimitMs = OX_TIME_MS; g.endsAt = null; g.acceptUntil = null; g.openedAt = null;
    g.responses = {}; g.tally = null; g.correctCount = 0; g.questionNo = 0;
    g._simPlan = []; g._simPtr = 0;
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
    g.responses = {}; g.tally = null; g.correctCount = 0; g.endsAt = null; g.acceptUntil = null;
  }

  /** 연습 모드: 가상 관객 응답 지연 계산 (기본 10초 → 0.5~9.2초, 짧은 제한시간은 비율로 축소) */
  function simDelayInWindow(limitMs, minS, maxS, marginMs, frac) {
    const limS = Math.max(0.5, limitMs / 1000);
    let startS = Math.min(minS, Math.max(0.1, limS * 0.2));
    let endS = Math.min(maxS, Math.max(startS + 0.25, limS - (marginMs || 500) / 1000));
    if (endS <= startS) { startS = 0.15; endS = Math.max(0.3, limS * 0.8); }
    return Math.max(120, Math.round((startS + (endS - startS) * frac) * 1000));
  }
  function simList() {
    const out = [];
    for (const p of participants.values()) if (p.isSim) out.push(p);
    return out;
  }
  function buildSimPlan(list, fromMs, limitMs) {
    const plan = [];
    for (const p of list) {
      const delayMs = Math.max(fromMs, simDelayInWindow(limitMs, 0.5, 9.2, 500, Math.random()));
      if (delayMs >= limitMs - 80) continue;
      const correct = crypto.randomInt(100) < 70;
      plan.push({ id: p.id, delayMs, choice: correct ? g.answer : (g.answer === 'O' ? 'X' : 'O') });
    }
    plan.sort((a, b) => a.delayMs - b.delayMs);
    return plan;
  }
  function applyAnswer(p, ch) {
    if (!p || !ch || g.responses[p.id]) return false;
    g.responses[p.id] = ch;
    return true;
  }
  function processSimPlan() {
    if (!g._simPlan.length || g._simPtr >= g._simPlan.length) return;
    const elapsed = Date.now() - (g.openedAt || Date.now());
    let changed = false;
    while (g._simPtr < g._simPlan.length && g._simPlan[g._simPtr].delayMs <= elapsed) {
      const it = g._simPlan[g._simPtr++];
      const p = participants.get(it.id);
      if (!p || !p.isSim) continue;
      if (g.acceptUntil && Date.now() >= g.acceptUntil) continue;
      if (applyAnswer(p, it.choice)) changed = true;
    }
    if (changed) broadcastHostThrottled(100);
  }

  function openQuestion(secOverride) {
    clearGameTimers(g);
    let sec = Number(secOverride);
    if (!isFinite(sec) || sec <= 0) sec = OX_TIME_MS / 1000;
    sec = Math.max(3, Math.min(120, sec));
    g.timeLimitMs = Math.round(sec * 1000);
    g.openedAt = Date.now();
    g.endsAt = g.openedAt + g.timeLimitMs;
    // C4: 표시 마감은 endsAt 그대로, 서버 수용과 공개는 +500ms 그레이스 윈도우
    g.acceptUntil = g.endsAt + OX_GRACE_MS;
    g.responses = {}; g.tally = null; g.correctCount = 0; g.tickAcc = 0; g._lastPlayTick = 0;
    g.round++;
    g.status = 'open';
    g._simPlan = buildSimPlan(simList(), 0, g.timeLimitMs); g._simPtr = 0;
    if (phase === 'finished' || phase === 'lobby') { phase = 'playing'; pausedAt = null; }
    gLater(g.timeLimitMs + OX_GRACE_MS, () => { if (g.status === 'open') revealOx(true); });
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
    g.status = 'revealed'; g.endsAt = null; g.acceptUntil = null;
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
    g.status = 'finished'; g.endsAt = null; g.acceptUntil = null; phase = 'finished'; pausedAt = null;
    g.results = sortedParticipants().map((p, i) => ({
      rank: i + 1, id: p.id, nickname: p.nickname, team: p.team, color: p.color, score: p.score, isSim: !!p.isSim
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
    // C4: endsAt + 그레이스 윈도우(acceptUntil)까지 수용
    if (g.acceptUntil && Date.now() >= g.acceptUntil) return;
    const ch = payload && payload.choice === 'O' ? 'O' : (payload && payload.choice === 'X' ? 'X' : null);
    if (!ch || !applyAnswer(p, ch)) return;
    // 응답 1건마다 전원 emitTick 하지 않는다 — 호스트 집계만 스로틀 갱신, 관객은 4Hz 경량 tick
    broadcastHostThrottled(100);
  };

  g.tick = function (dt) {
    if (g.status !== 'open') return;
    processSimPlan();
    g.tickAcc += dt * 1000;
    if (g.tickAcc < 100) return;
    g.tickAcc = 0;
    const now = Date.now();
    const t = tallyNow();
    const frame = {
      t: 'ox', status: 'open', round: g.round, questionNo: g.questionNo,
      O: t.O, X: t.X, answered: t.O + t.X,
      remainingMs: Math.max(0, (g.endsAt || 0) - now), timeLimitMs: g.timeLimitMs
    };
    hostTick(frame);
    if (now - (g._lastPlayTick || 0) >= 250) { g._lastPlayTick = now; playTick(frame); }
  };

  g.onResume = function (ms) {
    if (g.status === 'open' && g.endsAt) g.endsAt += ms;
    if (g.status === 'open' && g.acceptUntil) g.acceptUntil += ms;
    if (g.status === 'open' && g.openedAt) g.openedAt += ms;
  };

  /** 연습 모드: 진행 중 문제에 합류한 가상 관객은 남은 시간 안에서 제출 시각을 잡는다 */
  g.simOnAdd = function (newSims) {
    if (g.status !== 'open' || phase !== 'playing' || !newSims || !newSims.length) return;
    const elapsed = Date.now() - (g.openedAt || Date.now());
    for (const p of newSims) {
      const delayMs = Math.max(elapsed + 150, simDelayInWindow(g.timeLimitMs, 0.5, 9.2, 500, 0.25 + Math.random() * 0.75));
      if (delayMs >= g.timeLimitMs - 60) continue;
      const correct = crypto.randomInt(100) < 70;
      g._simPlan.push({ id: p.id, delayMs, choice: correct ? g.answer : (g.answer === 'O' ? 'X' : 'O') });
    }
    g._simPlan.sort((a, b) => a.delayMs - b.delayMs);
    g._simPtr = 0;
  };

  /** 가상 관객 비우기 — 진행 중 응답·결과에서 즉시 제거 */
  g.simPurge = function (simIds) {
    for (const id of simIds) { if (g.responses[id]) delete g.responses[id]; }
    g._simPlan = (g._simPlan || []).filter((it) => !simIds.has(it.id));
    g._simPtr = 0;
    if (g.status === 'revealed' && g.answer) {
      let O = 0, X = 0, correct = 0;
      for (const ch of Object.values(g.responses)) { if (ch === 'O') O++; else if (ch === 'X') X++; if (ch === g.answer) correct++; }
      g.tally = { O, X }; g.correctCount = correct;
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      g.results = filtered.length ? filtered : null;
    }
    return false;
  };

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
      totalPlayers: connectedCount()
    };
  };
  /** 공통(전원 동일) 스냅샷 — 개인 정오답은 meSnapshot 으로 분리 */
  g.playSnapshot = function () {
    const revealed = g.status === 'revealed';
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
      totalPlayers: connectedCount(),
      historyCount: g.history.length,
      results: g.results ? g.results.slice(0, 10) : null
    };
  };
  g.meSnapshot = function (clientId, ctx) {
    const revealed = g.status === 'revealed';
    const mine = clientId ? (g.responses[clientId] || null) : null;
    const p = clientId ? participants.get(clientId) : null;
    return {
      meAnswer: mine,
      meCorrect: revealed ? (mine ? mine === g.answer : null) : null,
      meAwarded: revealed && mine && mine === g.answer ? g.points : 0,
      meScore: p ? p.score : null,
      meRank: p && ctx ? (ctx.rankMap.get(p.id) || null) : null
    };
  };
  return g;
}

/* ─────────── 4. 🔤 초성 퀴즈 (300문항 · 5장르 × 3난이도 · 10초 타이머 · 속도 순위 100점 누적) ─────────── */

const CS_BANK = require('./chosung-bank.js');
const CS_QUESTIONS = CS_BANK.QUESTIONS;
const CS_GENRES = CS_BANK.GENRES;
const CS_DIFFS = CS_BANK.DIFFICULTIES;
const CS_GENRE_KEYS = Object.keys(CS_GENRES);
const CS_DIFF_KEYS = Object.keys(CS_DIFFS);
/** 기본 제한 시간 10초 (호스트가 csTimeSec 으로 3~120초 조절 가능) */
const CS_TIME_MS = 10000;
const CS_MIN_SEC = 3;
const CS_MAX_SEC = 120;
/** C4: 표시 마감(endsAt)은 정확히 10.0초, 서버 수용은 마지막 순간 제출용 +300ms 유예 */
const CS_GRACE_MS = 300;

function chosungBankFilter(genre, difficulty) {
  const g = CS_GENRE_KEYS.includes(genre) ? genre : 'all';
  const d = CS_DIFF_KEYS.includes(difficulty) ? difficulty : 'all';
  return CS_QUESTIONS.filter((q) => (g === 'all' || q.genre === g) && (d === 'all' || q.difficulty === d));
}
function chosungGenreName(genre) { return genre === 'all' ? '전체 장르' : (CS_GENRES[genre] || genre); }
function chosungDiffName(difficulty) { return difficulty === 'all' ? '전체 난이도' : (CS_DIFFS[difficulty] || difficulty); }

/**
 * 초성 퀴즈 게임 상태.
 *  - 점수: 문제마다 정답을 가장 빨리 쓴 순서(서버 수신 순)로 1등 100점, 2등 99점, 3등 98점 … 최소 10점.
 *  - 누적: 점수·정답 수·정답까지 걸린 총 시간을 게임 내내 누적하며, [🔄 초기화] 때만 되돌린다.
 *  - 타이머: 기본 10초. endsAt(표시 마감)이 지나면 /play 입력이 잠기고, +300ms 유예 뒤 서버가 제출 창을 닫는다(closed).
 *  - 일시정지: 진행 중인 문제를 멈추면 남은 시간을 저장하고 상태를 paused 로 둔다. 재개 시 이어서 진행하며
 *    일시정지 동안 흐른 시간은 elapsedMs 에서 제외한다(askedAt 을 그만큼 뒤로 민다).
 *  - 필터 전환: 장르·난이도를 바꾸면 새 덱을 만들되 이미 출제한 문제는 뒤로 보내고 누적 점수·기록은 유지한다.
 */
function createChosung() {
  const g = {
    id: 'chosung', timers: [], status: 'ready',
    list: [], idx: -1, round: 0, questionsPlayed: 0,
    questionNo: 0, deckTotal: 0,
    genre: '', genreName: '', difficulty: '', difficultyName: '', isCustom: false,
    chosung: '', answer: '', aliases: [], answers: [], hint: '', hintRevealed: false,
    askedIds: new Set(), history: [], results: null,
    timeLimitMs: CS_TIME_MS, endsAt: null, acceptUntil: null, askedAt: 0,
    remainingMs: 0, pausedAt: null,
    winners: [], correctMap: {}, totalCorrect: 0, wrongFeed: [], wrongCount: 0, wrongBy: {},
    stats: {},            // clientId -> { score, correctCount, totalCorrectMs, lastRank, lastElapsedMs, lastPoints, lastRound }
    _lastWrongHost: 0, _lastTick: 0, _lastPlayTick: 0, _scoreSeq: 0,
    _rankCache: null, _rankMap: null, _rankAt: 0, _meRefresh: null,
    _simPlan: [], _simPtr: 0
  };
  let meRefreshTimer = null;
  function clearMeRefreshTimer() {
    if (meRefreshTimer) { clearTimeout(meRefreshTimer); meRefreshTimer = null; }
    g._meRefresh = null;
  }

  function csTimeLimitMs() {
    const sec = Number(settings.csTimeSec);
    const ok = isFinite(sec) && sec > 0 ? Math.max(CS_MIN_SEC, Math.min(CS_MAX_SEC, sec)) : CS_TIME_MS / 1000;
    return Math.round(ok * 1000);
  }
  function filterState() {
    const genre = CS_GENRE_KEYS.includes(settings.csGenre) ? settings.csGenre : 'all';
    const difficulty = CS_DIFF_KEYS.includes(settings.csDifficulty) ? settings.csDifficulty : 'all';
    const all = chosungBankFilter(genre, difficulty);
    let remaining = 0;
    for (const q of all) if (!g.askedIds.has(q.id)) remaining++;
    return { genre, difficulty, total: all.length, remaining, all };
  }
  function invalidateRanking() { g._rankAt = 0; }

  /** 현재 필터의 덱을 다시 만든다 — 안 푼 문제를 앞에, 이미 푼 문제는 뒤에(필요할 때만 반복) */
  function rebuildDeck() {
    const fs = filterState();
    const unasked = fs.all.filter((q) => !g.askedIds.has(q.id));
    const asked = fs.all.filter((q) => g.askedIds.has(q.id));
    const u = settings.csShuffle ? shuffle(unasked) : unasked;
    const a = settings.csShuffle ? shuffle(asked) : asked;
    g.list = u.concat(a);
    g.idx = -1;
    // 모든 문제를 소진했는데 필터가 바뀌어 새 문제가 생기면 다시 진행 가능 상태로
    if (g.status === 'finished' && unasked.length > 0) {
      g.status = 'ready';
      if (phase === 'finished') { phase = 'playing'; pausedAt = null; }
    }
    return fs;
  }

  function resetCurrentFields() {
    g.questionNo = 0; g.deckTotal = g.list.length;
    g.genre = ''; g.genreName = ''; g.difficulty = ''; g.difficultyName = ''; g.isCustom = false;
    g.chosung = ''; g.answer = ''; g.aliases = []; g.answers = []; g.hint = ''; g.hintRevealed = false;
    g.timeLimitMs = csTimeLimitMs(); g.endsAt = null; g.acceptUntil = null; g.askedAt = 0;
    g.remainingMs = 0; g.pausedAt = null;
    g.winners = []; g.correctMap = {}; g.totalCorrect = 0; g.wrongFeed = []; g.wrongCount = 0; g.wrongBy = {};
    g._simPlan = []; g._simPtr = 0;
  }

  function prepare() {
    clearGameTimers(g);
    clearMeRefreshTimer();
    g.askedIds = new Set();
    g.history = []; g.results = null;
    g.round = 0; g.questionsPlayed = 0;
    g.stats = {};
    g._lastWrongHost = 0; g._lastTick = 0; g._lastPlayTick = 0; g._scoreSeq = 0;
    rebuildDeck();
    resetCurrentFields();
    g.status = g.list.length ? 'ready' : 'finished';
    invalidateRanking();
  }

  function loadQuestion(item, idx) {
    g.idx = idx;
    g.isCustom = !!item.isCustom;
    g.genre = item.genre || (g.isCustom ? 'custom' : '');
    g.genreName = g.isCustom ? '직접 출제' : (CS_GENRES[item.genre] || item.genre || '—');
    g.difficulty = item.difficulty || '';
    g.difficultyName = g.isCustom ? '직접' : (CS_DIFFS[item.difficulty] || item.difficulty || '—');
    g.chosung = String(item.chosung || '').slice(0, 60);
    g.answer = String(item.answer || (item.answers && item.answers[0]) || '').slice(0, 60);
    g.aliases = Array.isArray(item.aliases) ? item.aliases.slice(0, 10).map((s) => String(s).slice(0, 60)) : [];
    g.answers = [g.answer].concat(g.aliases).filter(Boolean);
    g.hint = String(item.hint || '').slice(0, 200);
    g.hintRevealed = false;
    g.questionNo = g.isCustom ? 0 : (idx >= 0 ? idx + 1 : 0);
    g.deckTotal = g.list.length;
    g.winners = []; g.correctMap = {}; g.totalCorrect = 0; g.wrongFeed = []; g.wrongCount = 0;
    g.endsAt = null; g.acceptUntil = null; g.remainingMs = 0; g.pausedAt = null;
    g.timeLimitMs = csTimeLimitMs();
  }

  /* ── 연습 모드: 가상 관객 제출 계획 (서버가 정답을 알고 있지만 /play 로는 절대 내보내지 않는다) ── */
  function simList() {
    const out = [];
    for (const p of participants.values()) if (p.isSim) out.push(p);
    return out;
  }
  function wrongGuessFor(answer) {
    const base = String(answer || '정답');
    const nb = CS_BANK.normalizeAnswer(base);
    const cands = [base.slice(0, Math.max(1, base.length - 1)), base + '요', '아무거나', '정답', '모르겠어요', '패스']; 
    for (const c of cands) {
      const nc = CS_BANK.normalizeAnswer(c);
      if (nc && nc !== nb) return String(c).slice(0, 40);
    }
    return '오답';
  }
  function simDelayWindow(limS, minS, maxS, frac) {
    let startS = Math.min(minS, Math.max(0.2, limS * 0.25));
    let endS = Math.min(maxS, Math.max(startS + 0.3, limS - 0.5));
    if (endS <= startS) { startS = 0.2; endS = Math.max(0.4, limS * 0.8); }
    return Math.max(150, Math.round((startS + (endS - startS) * frac) * 1000));
  }
  function buildSimPlan(list, minDelayMs) {
    const plan = [];
    const limS = g.timeLimitMs / 1000;
    for (const p of list) {
      const roll = crypto.randomInt(100);
      if (roll >= 62) continue; // 약 38%는 미제출
      const kind = roll < 32 ? 'correct' : 'wrong'; // 정답 ~32% · 오답 ~30%
      const frac = Math.random();
      let delayMs;
      if (kind === 'correct') delayMs = simDelayWindow(limS, 0.9, Math.min(7.5, Math.max(2.0, limS - 0.6)), frac);
      else delayMs = simDelayWindow(limS, 1.4, Math.min(8.8, Math.max(2.2, limS - 0.5)), frac);
      if (minDelayMs && delayMs < minDelayMs) delayMs = minDelayMs + Math.round(Math.random() * 1200);
      if (delayMs >= g.timeLimitMs - 100) continue;
      plan.push({ id: p.id, delayMs, text: kind === 'correct' ? g.answer : wrongGuessFor(g.answer) });
    }
    plan.sort((a, b) => a.delayMs - b.delayMs);
    return plan;
  }

  function openQuestion(secOverride) {
    clearGameTimers(g);
    let sec = Number(secOverride);
    if (!isFinite(sec) || sec <= 0) sec = csTimeLimitMs() / 1000;
    sec = Math.max(CS_MIN_SEC, Math.min(CS_MAX_SEC, sec));
    g.timeLimitMs = Math.round(sec * 1000);
    g.askedAt = Date.now();
    g.endsAt = g.askedAt + g.timeLimitMs;
    g.acceptUntil = g.endsAt + CS_GRACE_MS;
    g.remainingMs = 0; g.pausedAt = null;
    g.winners = []; g.correctMap = {}; g.totalCorrect = 0; g.wrongFeed = []; g.wrongCount = 0; g.wrongBy = {};
    g._lastTick = 0; g._lastPlayTick = 0;
    g.round++; g.questionsPlayed = g.round;
    g.status = 'open';
    g._simPlan = buildSimPlan(simList(), 0); g._simPtr = 0;
    if (phase === 'finished' || phase === 'lobby') { phase = 'playing'; pausedAt = null; }
    gLater(g.timeLimitMs + CS_GRACE_MS, () => { if (g.status === 'open') closeChosung(true); });
    emitEvent('chosung:ask', {
      round: g.round, questionsPlayed: g.questionsPlayed, questionNo: g.questionNo, totalQuestions: g.deckTotal,
      isCustom: g.isCustom, genre: g.genre, genreName: g.genreName, difficulty: g.difficulty, difficultyName: g.difficultyName,
      chosung: g.chosung, timeLimitMs: g.timeLimitMs, endsAt: g.endsAt
    });
    broadcastAll();
  }

  /** 제한 시간 만료 — 제출 창을 닫는다 (status: closed). 정답 공개·힌트 공개는 이후에도 가능 */
  function closeChosung(auto) {
    if (g.status !== 'open') return;
    clearGameTimers(g);
    g.status = 'closed'; g.endsAt = null; g.acceptUntil = null; g.remainingMs = 0; g.pausedAt = null;
    emitEvent('chosung:close', {
      round: g.round, questionNo: g.questionNo, totalQuestions: g.deckTotal,
      totalCorrect: g.totalCorrect, auto: !!auto
    });
    broadcastAll();
  }

  function pauseChosung() {
    if (g.status !== 'open') { toastHost('진행 중인 문제만 일시정지할 수 있습니다.', 'warn'); return; }
    clearGameTimers(g);
    g.remainingMs = Math.max(0, (g.endsAt || Date.now()) - Date.now());
    g.pausedAt = Date.now();
    g.endsAt = null; g.acceptUntil = null;
    g.status = 'paused';
    emitEvent('chosung:pause', { round: g.round, remainingMs: g.remainingMs, timeLimitMs: g.timeLimitMs });
    broadcastAll();
  }

  function resumeChosung() {
    if (g.status !== 'paused') { toastHost('일시정지된 문제가 없습니다.', 'warn'); return; }
    const nowTs = Date.now();
    const pausedMs = Math.max(0, nowTs - (g.pausedAt || nowTs));
    g.askedAt += pausedMs; // 일시정지 동안 흐른 시간은 응답 속도에서 제외
    const rem = Math.max(0, g.remainingMs || 0);
    g.endsAt = nowTs + rem;
    g.acceptUntil = g.endsAt + CS_GRACE_MS;
    g.pausedAt = null; g.remainingMs = 0;
    g.status = 'open';
    clearGameTimers(g);
    gLater(rem + CS_GRACE_MS, () => { if (g.status === 'open') closeChosung(true); });
    emitEvent('chosung:resume', { round: g.round, endsAt: g.endsAt, timeLimitMs: g.timeLimitMs, remainingMs: rem });
    broadcastAll();
  }

  function revealChosung(auto) {
    if (g.status !== 'open' && g.status !== 'closed' && g.status !== 'paused') return;
    clearGameTimers(g);
    g.status = 'revealed'; g.endsAt = null; g.acceptUntil = null; g.remainingMs = 0; g.pausedAt = null;
    g.hintRevealed = true;
    invalidateRanking();
    const winnersFull = g.winners.map((w) => ({
      id: w.id, nickname: w.nickname, team: w.team, color: w.color, answer: w.answer,
      rank: w.rank, elapsedMs: w.elapsedMs, points: w.points, isSim: !!w.isSim
    }));
    const rec = {
      round: g.round, questionNo: g.questionNo, totalQuestions: g.deckTotal, isCustom: g.isCustom,
      genre: g.genre, genreName: g.genreName, difficulty: g.difficulty, difficultyName: g.difficultyName,
      chosung: g.chosung, answer: g.answer, aliases: g.aliases, answers: g.answers, hint: g.hint,
      totalCorrect: g.totalCorrect, winners: winnersFull.slice(0, 100), auto: !!auto
    };
    g.history.push(rec);
    if (g.history.length > 200) g.history.shift();
    const playWinners = winnersFull.slice(0, 30).map((w) => ({
      nickname: w.nickname, answer: w.answer, rank: w.rank, color: w.color, elapsedMs: w.elapsedMs, points: w.points
    }));
    emitEvent('chosung:reveal', { ...rec, totalWinners: g.totalCorrect }, true,
      { ...rec, winners: playWinners, totalWinners: g.totalCorrect });
    broadcastAll();
  }

  function finishChosung() {
    if (g.status === 'finished') return;
    clearGameTimers(g);
    g.status = 'finished'; g.endsAt = null; g.acceptUntil = null; g.remainingMs = 0; g.pausedAt = null;
    phase = 'finished'; pausedAt = null;
    invalidateRanking();
    g.results = cachedRanking().rows.map((r) => ({
      rank: r.rank, id: r.id, nickname: r.nickname, team: r.team, color: r.color, isSim: !!r.isSim,
      score: r.score, correctCount: r.correctCount, totalCorrectMs: r.totalCorrectMs
    }));
    emitEvent('chosung:finish', { results: g.results.slice(0, 10), totalQuestions: g.questionsPlayed }, true,
      { results: g.results.slice(0, 10), totalQuestions: g.questionsPlayed });
    broadcastAll();
  }

  /** 누적 순위 — 점수 내림차순, 동점이면 정답 수 많은 순, 그다음 정답까지 걸린 총 시간이 짧은 순 */
  function computeStandings() {
    const rows = [];
    for (const p of participants.values()) {
      const st = g.stats[p.id] || null;
      rows.push({
        id: p.id, nickname: p.nickname, team: p.team, color: p.color, connected: p.connected, isSim: !!p.isSim,
        score: p.score, correctCount: st ? st.correctCount : 0, totalCorrectMs: st ? st.totalCorrectMs : 0,
        lastRank: st ? st.lastRank : 0, lastElapsedMs: st ? st.lastElapsedMs : null, lastPoints: st ? st.lastPoints : 0,
        joinedAt: p.joinedAt
      });
    }
    rows.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      const ta = a.correctCount > 0 ? a.totalCorrectMs : Infinity;
      const tb = b.correctCount > 0 ? b.totalCorrectMs : Infinity;
      if (ta !== tb) return ta - tb;
      return a.joinedAt - b.joinedAt;
    });
    for (let i = 0; i < rows.length; i++) rows[i].rank = i + 1;
    return rows;
  }
  /**
   * 누적 순위 캐시 — 1,000명이 동시에 정답을 내도 정렬은 150ms 에 한 번만 한다.
   * (방송 1회·같은 순간의 개인 me 푸시 여러 건이 같은 결과를 재사용 → O(N² log N) 방지)
   */
  function cachedRanking(force) {
    const nowTs = Date.now();
    const key = participants.size + '|' + g.round + '|' + g.status;
    if (!force && g._rankCache && g._rankMap && g._rankAt && (nowTs - g._rankAt) < 150
      && g._rankKey === key && g._rankCacheLen === (g._rankCache ? g._rankCache.length : -1)) {
      return { rows: g._rankCache, map: g._rankMap };
    }
    const rows = computeStandings();
    const map = new Map();
    for (const r of rows) map.set(r.id, r.rank);
    g._rankCache = rows; g._rankMap = map; g._rankKey = key; g._rankAt = nowTs;
    g._rankCacheLen = rows.length;
    return { rows, map };
  }

  /** 정답자 본인에게만 즉시 최신 누적 점수·순위(me) 푸시 — 전원 브로드캐스트 없음 */
  function pushMeToPlayer(p) {
    if (!p) return;
    const s = playerSocket(p.id);
    if (!s) return;
    try {
      const mg = g.meSnapshot(p.id);
      s.emit('me', {
        me: { id: p.id, nickname: p.nickname, team: p.team, score: p.score, color: p.color, rank: mg.meRank || null },
        game: mg,
        seq: ++playStateSeq
      });
    } catch (e) { /* ignore */ }
  }
  /** 같은 순간 정답자 여럿의 순위를 300ms 뒤 한 번만 재계산해 각자에게 me 푸시 */
  function scheduleMeRefresh(p) {
    g._meRefresh = g._meRefresh || new Set();
    g._meRefresh.add(p.id);
    if (meRefreshTimer) return;
    meRefreshTimer = setTimeout(() => {
      meRefreshTimer = null;
      const ids = g._meRefresh ? Array.from(g._meRefresh) : [];
      g._meRefresh = new Set();
      invalidateRanking();
      for (const cid of ids) {
        const pp = participants.get(cid);
        if (pp && pp.connected) pushMeToPlayer(pp);
      }
    }, 300);
    if (meRefreshTimer.unref) meRefreshTimer.unref();
  }

  g.start = function () {
    if (g.status === 'finished') {
      toastHost('모든 문제가 끝났습니다. 다른 장르·난이도를 고르거나 [🔄 초기화]를 누르세요.', 'warn');
      return false;
    }
    return true;
  };

  g.action = function (type, payload) {
    if (type === 'chosung:start') {
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 시작하세요.', 'warn'); return; }
      if (g.status === 'open' || g.status === 'paused' || g.status === 'closed' || g.status === 'revealed') {
        toastHost('이미 문제가 진행 중입니다. [⏭ 다음 문제]를 누르세요.', 'warn'); return;
      }
      if (g.status === 'finished') { toastHost('모든 문제가 끝났습니다. 다른 장르·난이도를 고르거나 [🔄 초기화]를 누르세요.', 'warn'); return; }
      if (!g.list.length) rebuildDeck();
      if (!g.list.length) { toastHost('출제할 문제가 없습니다.', 'warn'); return; }
      loadQuestion(g.list[0], 0);
      g.askedIds.add(g.list[0].id);
      openQuestion(payload && payload.timeLimitSec);
    } else if (type === 'chosung:ask') {
      // 직접 출제(커스텀 문제) — 기존 기능 유지. 점수는 누적 순위 규칙(1등 100점…)을 그대로 따른다.
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 시작하세요.', 'warn'); return; }
      const ch = String((payload && payload.chosung) || '').trim().slice(0, 60);
      const hint = String((payload && payload.hint) || '').trim().slice(0, 200);
      const raw = Array.isArray(payload && payload.answers) ? payload.answers.join(',') : String((payload && payload.answers) || '');
      const answers = raw.split(/[,\n/]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
      if (!ch) { toastHost('초성을 입력하세요. (예: ㄷㅎㅁㄱ)', 'warn'); return; }
      if (answers.length === 0) { toastHost('정답을 입력하세요. (쉼표로 여러 정답 허용)', 'warn'); return; }
      loadQuestion({ genre: 'custom', difficulty: '', chosung: ch, answer: answers[0], aliases: answers.slice(1), hint, isCustom: true }, g.idx);
      openQuestion(payload && payload.timeLimitSec);
    } else if (type === 'chosung:hint') {
      if (g.status !== 'open' && g.status !== 'closed' && g.status !== 'paused') { toastHost('진행 중인 문제가 없습니다.', 'warn'); return; }
      if (!g.hint) { toastHost('이 문제에는 힌트가 없습니다.', 'warn'); return; }
      if (g.hintRevealed) { toastHost('이미 힌트가 공개되었습니다.', 'warn'); return; }
      g.hintRevealed = true;
      emitEvent('chosung:hint', { round: g.round, hint: g.hint }, true);
      broadcastAll();
    } else if (type === 'chosung:pause') {
      pauseChosung();
    } else if (type === 'chosung:resume') {
      resumeChosung();
    } else if (type === 'chosung:reveal') {
      if (g.status === 'open' || g.status === 'closed' || g.status === 'paused') revealChosung(false);
      else toastHost('진행 중인 문제가 없습니다.', 'warn');
    } else if (type === 'chosung:next' || type === 'chosung:advance') {
      if (phase === 'paused') { toastHost('일시정지 중입니다. 재개 후 진행하세요.', 'warn'); return; }
      if (g.status === 'open' || g.status === 'paused') revealChosung(false);
      if (g.status === 'finished') { toastHost('마지막 문제까지 모두 끝났습니다.', 'warn'); return; }
      let nextIdx = g.idx < 0 ? 0 : g.idx + 1;
      if (nextIdx >= g.list.length) { finishChosung(); return; }
      loadQuestion(g.list[nextIdx], nextIdx);
      g.askedIds.add(g.list[nextIdx].id);
      openQuestion();
    } else if (type === 'chosung:reset') {
      // 🔄 초기화 — 누적 점수·정답 기록·출제 이력을 모두 되돌린다 (필터 전환과 달리 여기서만 초기화)
      clearGameTimers(g);
      for (const [cid, st] of Object.entries(g.stats)) {
        const p = participants.get(cid);
        if (p && st && st.score) p.score = Math.max(0, p.score - st.score);
      }
      g.stats = {};
      g.askedIds = new Set();
      g.history = []; g.results = null;
      g.round = 0; g.questionsPlayed = 0;
      g._scoreSeq = 0;
      clearMeRefreshTimer();
      rebuildDeck();
      resetCurrentFields();
      g.status = g.list.length ? 'ready' : 'finished';
      invalidateRanking();
      broadcastAll();
    }
  };

  /** 장르·난이도·섞기·제한시간 설정이 바뀔 때 — 누적 점수와 출제 이력은 그대로 두고 덱만 새로 만든다 */
  g.onSettingsChange = function () {
    rebuildDeck();
    if (g.status !== 'open' && g.status !== 'paused' && g.status !== 'closed' && g.status !== 'revealed' && g.status !== 'finished') {
      g.status = g.list.length ? 'ready' : 'finished';
    }
    if (g.status === 'ready') resetCurrentFields();
    invalidateRanking();
  };

  g.onJoin = function () { invalidateRanking(); };

  g.onScoreReset = function () {
    for (const st of Object.values(g.stats)) st.score = 0;
    invalidateRanking();
  };

  /** 정답/오답 처리 공통 로직 — 실제 관객(playAction)과 가상 관객(processSimPlan) 모두 이 함수를 탄다 */
  function applyChosungText(p, text) {
    if (!p || !text || g.correctMap[p.id]) return;
    const nowTs = Date.now();
    const nt = CS_BANK.normalizeAnswer(text);
    const ok = nt.length > 0 && g.answers.some((a) => CS_BANK.normalizeAnswer(a) === nt);
    if (ok) {
      const rank = g.winners.length + 1;
      const points = CS_BANK.rankPoints(rank);
      const elapsedMs = Math.max(0, nowTs - g.askedAt);
      const w = { id: p.id, nickname: p.nickname, team: p.team, color: p.color, answer: text, rank, elapsedMs, points, round: g.round, isSim: !!p.isSim };
      g.winners.push(w); g.correctMap[p.id] = w; g.totalCorrect++;
      const st = g.stats[p.id] || (g.stats[p.id] = { score: 0, correctCount: 0, totalCorrectMs: 0, lastRank: 0, lastElapsedMs: null, lastPoints: 0, lastRound: 0 });
      st.score += points; st.correctCount += 1; st.totalCorrectMs += elapsedMs;
      st.lastRank = rank; st.lastElapsedMs = elapsedMs; st.lastPoints = points; st.lastRound = g.round;
      addScore(p.id, points);
      g._scoreSeq++;
      // C5: 정답 이벤트는 호스트(피드)와 정답자 본인에게만 — 1,000명 전원 브로드캐스트 없음
      emitEvent('chosung:correct', w, false);
      emitEventToPlayer(p.id, 'chosung:correct', w);
      if (playerSocket(p.id)) { pushMeToPlayer(p); scheduleMeRefresh(p); }
      broadcastHostThrottled(250);
    } else {
      g.wrongCount++;
      g.wrongBy[p.id] = (g.wrongBy[p.id] || 0) + 1;
      g.wrongFeed.push({ id: p.id, nickname: p.nickname, text });
      if (g.wrongFeed.length > 40) g.wrongFeed.shift();
      const wrongData = { id: p.id, nickname: p.nickname, text, total: g.wrongCount };
      // 호스트 피드 스로틀(120ms) + 오답자 본인에게만 개인 피드백
      if (nowTs - (g._lastWrongHost || 0) >= 120) { g._lastWrongHost = nowTs; emitEvent('chosung:wrong', wrongData, false); }
      emitEventToPlayer(p.id, 'chosung:wrong', wrongData);
    }
  }

  /** 연습 모드: 틱마다 제출 시각이 된 가상 관객을 처리 — 일시정지(status paused·전역 정지) 중에는 tick 자체가 멈춘다 */
  function processSimPlan() {
    if (!g._simPlan.length || g._simPtr >= g._simPlan.length) return;
    if (g.status !== 'open' || !g.askedAt) return;
    const elapsed = Date.now() - g.askedAt;
    while (g._simPtr < g._simPlan.length && g._simPlan[g._simPtr].delayMs <= elapsed) {
      const it = g._simPlan[g._simPtr++];
      if (it.done) continue;
      it.done = true;
      const p = participants.get(it.id);
      if (!p || !p.isSim) continue;
      if (g.acceptUntil && Date.now() > g.acceptUntil) continue;
      applyChosungText(p, it.text);
    }
  }

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'chosung:submit' || !p) return;
    if (g.status === 'paused') {
      if (rateOk(socket, 'chosungPaused', 2, 1000)) emitEventToPlayer(p.id, 'chosung:paused', { round: g.round, remainingMs: g.remainingMs });
      return;
    }
    if (g.status !== 'open') {
      if (rateOk(socket, 'chosungClosed', 2, 1000)) emitEventToPlayer(p.id, 'chosung:closed', { round: g.round, reason: g.status });
      return;
    }
    const nowTs = Date.now();
    if (!g.askedAt || (g.acceptUntil && nowTs > g.acceptUntil)) {
      if (rateOk(socket, 'chosungClosed', 2, 1000)) emitEventToPlayer(p.id, 'chosung:closed', { round: g.round, reason: 'timeout' });
      return;
    }
    if (g.correctMap[p.id]) return; // 이미 이번 문제 정답 — 중복 가점 없음
    if (!rateOk(socket, 'chosung', 3, 1000)) return;
    const text = String((payload && payload.text) || '').trim().slice(0, 40);
    if (!text) return;
    applyChosungText(p, text);
  };

  g.tick = function () {
    if (g.status !== 'open') return;
    processSimPlan();
    if (g.status !== 'open') return;
    const nowTs = Date.now();
    if (nowTs - (g._lastTick || 0) < 100) return;
    g._lastTick = nowTs;
    const frame = {
      t: 'chosung', status: 'open', round: g.round,
      remainingMs: Math.max(0, (g.endsAt || 0) - nowTs), timeLimitMs: g.timeLimitMs, totalCorrect: g.totalCorrect
    };
    hostTick(frame);
    if (nowTs - (g._lastPlayTick || 0) >= 250) { g._lastPlayTick = nowTs; playTick(frame); }
  };

  /** 전체 일시정지(host:pause) 후 재개 시 — 흐른 시간만큼 마감과 속도 기준 시각을 뒤로 민다 */
  g.onResume = function (ms) {
    if (!ms || ms <= 0) return;
    if (g.status === 'open' && g.endsAt) {
      g.endsAt += ms; g.acceptUntil += ms; g.askedAt += ms;
    }
    if (g.status === 'paused' && g.pausedAt) g.pausedAt += ms;
  };

  /** 연습 모드: 진행 중 문제에 합류한 가상 관객은 남은 시간 안에서 제출 시각을 잡는다 */
  g.simOnAdd = function (newSims) {
    if (g.status !== 'open' || phase !== 'playing' || !newSims || !newSims.length) return;
    const elapsed = Date.now() - (g.askedAt || Date.now());
    const extra = buildSimPlan(newSims, elapsed + 250);
    g._simPlan = g._simPlan.concat(extra).sort((a, b) => a.delayMs - b.delayMs);
    g._simPtr = 0;
  };

  /** 가상 관객 비우기 — 진행 중 정답·응답·순위·기록에서 즉시 제거 */
  g.simPurge = function (simIds) {
    g._simPlan = (g._simPlan || []).filter((it) => !simIds.has(it.id));
    g._simPtr = 0;
    g.winners = (g.winners || []).filter((w) => !simIds.has(w.id));
    for (const id of simIds) { delete g.correctMap[id]; delete g.stats[id]; }
    g.totalCorrect = g.winners.length;
    for (const id of simIds) { if (g.wrongBy && g.wrongBy[id]) { g.wrongCount = Math.max(0, g.wrongCount - g.wrongBy[id]); delete g.wrongBy[id]; } }
    g.wrongFeed = (g.wrongFeed || []).filter((w) => !simIds.has(w.id));
    for (const rec of g.history || []) {
      if (Array.isArray(rec.winners)) {
        rec.winners = rec.winners.filter((w) => !simIds.has(w.id));
        rec.totalCorrect = rec.winners.length;
      }
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      g.results = filtered.length ? filtered : null;
    }
    invalidateRanking();
    return false;
  };

  g.hostSnapshot = function () {
    const fs = filterState();
    const rk = cachedRanking();
    return {
      id: 'chosung', status: g.status,
      chosung: g.chosung, hint: g.hint, hintRevealed: g.hintRevealed,
      answer: g.answer, aliases: g.aliases, answers: g.answers,
      genre: g.genre, genreName: g.genreName, difficulty: g.difficulty, difficultyName: g.difficultyName, isCustom: g.isCustom,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt, acceptUntil: g.acceptUntil, remainingMs: g.remainingMs,
      round: g.round, questionsPlayed: g.questionsPlayed, questionNo: g.questionNo, totalQuestions: g.deckTotal,
      filterGenre: fs.genre, filterGenreName: chosungGenreName(fs.genre),
      filterDifficulty: fs.difficulty, filterDifficultyName: chosungDiffName(fs.difficulty),
      filterTotal: fs.total, filterRemaining: fs.remaining,
      bankTotal: CS_QUESTIONS.length, idx: g.idx,
      winners: g.winners.slice(0, 100).map((w) => ({
        id: w.id, nickname: w.nickname, team: w.team, color: w.color, answer: w.answer,
        rank: w.rank, elapsedMs: w.elapsedMs, points: w.points, isSim: !!w.isSim
      })),
      totalWinners: g.winners.length, totalCorrect: g.totalCorrect, wrongCount: g.wrongCount,
      wrongFeed: g.wrongFeed.slice(-8),
      ranking: rk.rows.slice(0, 100).map((r) => ({
        rank: r.rank, id: r.id, nickname: r.nickname, team: r.team, color: r.color, connected: r.connected, isSim: !!r.isSim,
        score: r.score, correctCount: r.correctCount, totalCorrectMs: r.totalCorrectMs,
        lastRank: r.lastRank, lastElapsedMs: r.lastElapsedMs, lastPoints: r.lastPoints
      })),
      rankingTotal: rk.rows.length,
      history: g.history.slice(-30), results: g.results,
      totalPlayers: connectedCount()
    };
  };

  /** 공통(전원 동일) 관객 스냅샷 — 진행 중에는 정답·별칭·힌트를 절대 포함하지 않는다 */
  g.playSnapshot = function () {
    const revealed = g.status === 'revealed';
    const rk = cachedRanking();
    const winners = g.winners.slice(0, 30).map((w) => {
      const o = { nickname: w.nickname, rank: w.rank, color: w.color, elapsedMs: w.elapsedMs, points: w.points };
      if (revealed) o.answer = w.answer;
      return o;
    });
    const snap = {
      id: 'chosung', status: g.status, chosung: g.chosung,
      hint: (g.hintRevealed || revealed) ? g.hint : null,
      hintRevealed: !!(g.hintRevealed || revealed),
      hintAvailable: !!g.hint,
      genre: g.genre, genreName: g.genreName, difficulty: g.difficulty, difficultyName: g.difficultyName, isCustom: g.isCustom,
      timeLimitMs: g.timeLimitMs, endsAt: g.endsAt,
      remainingMs: g.status === 'paused' ? g.remainingMs : null,
      round: g.round, questionsPlayed: g.questionsPlayed,
      questionNo: g.questionNo, totalQuestions: g.deckTotal,
      winners, totalWinners: g.totalCorrect, totalCorrect: g.totalCorrect,
      totalPlayers: connectedCount(),
      historyCount: g.history.length,
      top: rk.rows.slice(0, 5).map((r) => ({ rank: r.rank, nickname: r.nickname, color: r.color, score: r.score, correctCount: r.correctCount })),
      results: g.results ? g.results.slice(0, 10) : null
    };
    if (revealed) {
      snap.answer = g.answer; snap.aliases = g.aliases; snap.answers = g.answers;
    }
    return snap;
  };

  g.meSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    const st = clientId ? g.stats[clientId] : null;
    const mine = clientId ? g.correctMap[clientId] : null;
    const rank = clientId ? (cachedRanking().map.get(clientId) || null) : null;
    return {
      meCorrect: !!mine,
      meRank: rank,
      meRoundRank: mine ? mine.rank : null,
      meRoundElapsedMs: mine ? mine.elapsedMs : null,
      meRoundPoints: mine ? mine.points : 0,
      meScore: p ? p.score : null,
      meCorrectCount: st ? st.correctCount : 0,
      meTotalCorrectMs: st ? st.totalCorrectMs : 0,
      meLastRank: st ? (st.lastRank || null) : null,
      meLastElapsedMs: st && st.lastElapsedMs != null ? st.lastElapsedMs : null,
      meLastPoints: st ? (st.lastPoints || 0) : 0
    };
  };

  prepare();
  return g;
}

/* ─────────── 5. 🎈 풍선 터뜨리기 ─────────── */

function createBalloon() {
  const g = { id: 'balloon', timers: [], status: 'ready', total: 0, popped: 0, byId: {}, names: {}, points: 10, results: null, _resultMap: new Map(), _lastTick: 0, _simAcc: {}, _simBudget: 0 };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    g.total = Math.max(10, Math.min(200, settings.participantCount * 2));
    g.popped = 0; g.byId = {}; g.names = {}; g.points = D.balloonPoints; g.results = null; g._resultMap = new Map(); g._lastTick = 0; g._simAcc = {}; g._simBudget = 0;
    g.status = 'playing';
    return true;
  };

  function topBy() {
    return Object.keys(g.byId).map((id) => ({ id, nickname: g.names[id] || '?', count: g.byId[id] }))
      .sort((a, b) => b.count - a.count).slice(0, 5);
  }

  function applyBalloonPop(p, socket) {
    g.popped++; g.byId[p.id] = (g.byId[p.id] || 0) + 1; g.names[p.id] = p.nickname;
    addScore(p.id, g.points);
    // C5: 풍선 터뜨림은 호스트 전용 이벤트, 관객은 본인에게만 가벼운 me:tick
    emitEvent('balloon:pop', {
      popper: p.id, nickname: p.nickname, team: p.team, color: p.color,
      points: g.points, popped: g.popped, total: g.total, myPops: g.byId[p.id]
    }, false);
    if (socket) playMeTick(socket, { t: 'balloon', myPops: g.byId[p.id], popped: g.popped, total: g.total, score: p.score });
  }

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'balloon:pop' || g.status !== 'playing' || phase !== 'playing') return;
    if (!rateOk(socket, 'balloon', 10, 1000)) return;
    applyBalloonPop(p, socket);
    if (g.popped >= g.total) finishBalloon(); else broadcastHostThrottled(250);
  };

  g.action = function (type) {
    if (type === 'balloon:popHost') {
      if (g.status !== 'playing') return;
      g.popped++;
      emitEvent('balloon:pop', { popper: null, nickname: '호스트', color: '#64748b', points: 0, popped: g.popped, total: g.total, host: true }, false);
      if (g.popped >= g.total) finishBalloon(); else broadcastHost();
    } else if (type === 'balloon:end') {
      if (g.status === 'playing') finishBalloon();
    }
  };

  /** 공통 경량 tick — 관객에게 진행 상황을 4Hz로 전달 */
  g.tick = function (dt) {
    if (g.status !== 'playing') return;
    // 연습 모드: 가상 관객이 자동으로 풍선을 터뜨린다 — 초당 8개 예산으로 1,000명에서도 폭주 방지
    if (simTotal > 0) {
      const step = (typeof dt === 'number' && dt > 0) ? dt : 0.05;
      g._simBudget = Math.min(8, (g._simBudget || 0) + 8 * step);
      for (const p of participants.values()) {
        if (!p.isSim) continue;
        const rate = simRateFor(p, 0.2, 0.5);
        g._simAcc[p.id] = (g._simAcc[p.id] || 0) + rate * step;
        while (g._simAcc[p.id] >= 1) {
          g._simAcc[p.id] -= 1;
          if (g._simBudget < 1) { g._simAcc[p.id] = Math.min(g._simAcc[p.id], 0.9); break; }
          g._simBudget -= 1;
          applyBalloonPop(p, null);
          if (g.popped >= g.total) { finishBalloon(); break; }
        }
        if (g.status !== 'playing') break;
      }
      if (g.status !== 'playing') return;
      broadcastHostThrottled(250);
    }
    const now = Date.now();
    if (now - (g._lastTick || 0) < 250) return;
    g._lastTick = now;
    playTick({ t: 'balloon', status: g.status, popped: g.popped, total: g.total });
  };

  function finishBalloon() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null;
    const list = Object.keys(g.byId).map((id) => ({ id, nickname: g.names[id] || '?', count: g.byId[id], isSim: isSimId(id) }))
      .sort((a, b) => b.count - a.count);
    const results = list.map((r, i) => ({ ...r, rank: i + 1 }));
    [100, 70, 50, 30, 20, 10].forEach((pts, i) => { if (results[i]) addScore(results[i].id, pts); });
    g.results = results;
    g._resultMap = new Map(results.map((r) => [r.id, r]));
    emitEvent('balloon:finish', { results }, true, { results: results.slice(0, 10), total: results.length });
    broadcastAll();
  }

  g.hostSnapshot = function () {
    return { id: 'balloon', status: g.status, total: g.total, popped: g.popped, points: g.points, top: topBy(), results: g.results };
  };
  g.playSnapshot = function () {
    return { id: 'balloon', status: g.status, total: g.total, popped: g.popped, top: topBy(), results: g.results ? g.results.slice(0, 5) : null };
  };
  g.meSnapshot = function (clientId) {
    return { myPops: (clientId && g.byId[clientId]) || 0, myResult: clientId ? (g._resultMap.get(clientId) || null) : null };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 관객이 터뜨린 풍선 수·결과를 즉시 정리 */
  g.simPurge = function (simIds) {
    let simPops = 0;
    for (const id of simIds) {
      if (g.byId[id] != null) { simPops += g.byId[id]; delete g.byId[id]; }
      delete g.names[id];
    }
    g.popped = Math.max(0, g.popped - simPops);
    g._simAcc = {}; g._simBudget = 0;
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      g.results = filtered.length ? filtered : null;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
    }
    return false;
  };
  return g;
}

/* ─────────── 6. 🙈 눈감고 10초 ─────────── */

function createTen() {
  const g = {
    id: 'ten', timers: [], status: 'ready', targetMs: 10000, startedAt: null,
    users: {}, results: null, finishedCount: 0, countingCount: 0, pauseOffsetMs: 0,
    _resultMap: new Map(), _lastTick: 0, _simStop: {}
  };

  function applyTenGo(p, startAt) {
    if (g.users[p.id]) return;
    g.users[p.id] = { id: p.id, nickname: p.nickname, team: p.team, startAt: startAt || Date.now(), stopAt: null, elapsed: null };
    g.countingCount++;
  }
  function applyTenStop(p) {
    const u = g.users[p.id];
    if (!u || u.stopAt) return false;
    u.stopAt = Date.now();
    u.elapsed = Math.max(0, u.stopAt - u.startAt - g.pauseOffsetMs);
    g.finishedCount++;
    // H3: 자동 종료 집계는 현재 연결된 참가자 수 기준
    const cc = connectedCount();
    if (cc > 0 && g.finishedCount >= cc) {
      gLater(1200, () => { if (g.status === 'playing') finishTen(); });
    }
    return true;
  }

  g.start = function () {
    g.status = 'playing'; g.startedAt = Date.now(); g.users = {}; g.results = null;
    g.finishedCount = 0; g.countingCount = 0; g.pauseOffsetMs = 0; g._resultMap = new Map(); g._lastTick = 0; g._simStop = {};
    gLater(45000, () => { if (g.status === 'playing') finishTen(); });
    // 연습 모드: 가상 관객은 시작과 동시에 눈을 감고 8.5~11.5초 사이 자연스러운 분포로 멈춘다
    for (const p of participants.values()) {
      if (!p.isSim) continue;
      applyTenGo(p, g.startedAt);
      g._simStop[p.id] = 8500 + crypto.randomInt(3001);
    }
    emitEvent('ten:start', { targetMs: g.targetMs });
    return true;
  };

  g.playAction = function (type, payload, p) {
    if (type === 'ten:go') {
      if (g.status !== 'playing' || g.users[p.id]) return;
      applyTenGo(p, Date.now());
      // C5: 조작 1건마다 전원 tick 대신 250ms 스로틀 경량 tick으로 집계 반영
    } else if (type === 'ten:stop') {
      if (g.status !== 'playing') return;
      applyTenStop(p);
    }
  };

  g.tick = function () {
    if (g.status !== 'playing') return;
    const now = Date.now();
    if (simTotal > 0) {
      for (const p of participants.values()) {
        if (!p.isSim) continue;
        let u = g.users[p.id];
        if (!u) { applyTenGo(p, now); g._simStop[p.id] = 8500 + crypto.randomInt(3001); u = g.users[p.id]; }
        if (u.stopAt) continue;
        if (g._simStop[p.id] == null) g._simStop[p.id] = 8500 + crypto.randomInt(3001);
        if (now - u.startAt - g.pauseOffsetMs >= g._simStop[p.id]) {
          applyTenStop(p);
          if (g.status !== 'playing') return;
        }
      }
    }
    if (now - (g._lastTick || 0) < 250) return;
    g._lastTick = now;
    emitTick({ t: 'ten', counting: g.countingCount, stopped: g.finishedCount, targetMs: g.targetMs });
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
      return { id: u.id, nickname: u.nickname, team: u.team, isSim: isSimId(u.id), elapsedMs: Math.round(el), diffMs: Math.round(diff) };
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
    g._resultMap = new Map(list.map((r) => [r.id, r]));
    emitEvent('ten:result', { results: list.slice(0, 5), targetMs: g.targetMs });
    broadcastAll();
  }

  g.onResume = function (ms) { g.pauseOffsetMs += ms; };

  g.hostSnapshot = function () {
    return {
      id: 'ten', status: g.status, targetMs: g.targetMs, startedAt: g.startedAt,
      counting: g.countingCount, stopped: g.finishedCount, results: g.results, totalPlayers: connectedCount()
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'ten', status: g.status, targetMs: g.targetMs,
      counting: g.countingCount, stopped: g.finishedCount, totalPlayers: connectedCount(),
      results: g.status === 'finished' && g.results ? g.results.slice(0, 5) : null
    };
  };
  g.meSnapshot = function (clientId) {
    const u = clientId ? g.users[clientId] : null;
    return {
      meStarted: !!u, meStopped: !!(u && u.stopAt),
      meResult: clientId ? (g._resultMap.get(clientId) || null) : null
    };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 관객의 기록·결과를 즉시 제거 */
  g.simPurge = function (simIds) {
    for (const id of simIds) { delete g.users[id]; delete g._simStop[id]; }
    g.countingCount = Object.keys(g.users).length;
    g.finishedCount = Object.values(g.users).filter((u) => u.stopAt).length;
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      g.results = filtered.length ? filtered : null;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
    }
    return false;
  };
  return g;
}

/* ─────────── 7. 🌈 색깔 눈치 게임 ─────────── */

function createColor() {
  const g = {
    id: 'color', timers: [], status: 'ready', round: 0, maxRounds: 10,
    target: null, ink: null, activeColors: [], winMs: 4500, deadline: null,
    choices: {}, alive: new Set(), eliminated: [], roundResults: null, results: null, teamMode: false,
    _resultMap: new Map(), _lastTick: 0, _simPlan: [], _simPtr: 0, _simRoundAt: 0
  };

  function aliveConnectedCount() {
    if (g.teamMode) return connectedCount();
    let n = 0;
    for (const p of participants.values()) if (p.connected && g.alive.has(p.id)) n++;
    return n;
  }

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.teamMode = settings.teamMode;
    g.activeColors = COLOR_IDS.slice(0, D.colorCount);
    g.winMs = D.colorWin; g.round = 0; g.maxRounds = 10;
    g.eliminated = []; g.roundResults = null; g.results = null; g.choices = {}; g._resultMap = new Map(); g._lastTick = 0;
    g.target = null; g.ink = null; g.deadline = null; g._simPlan = []; g._simPtr = 0; g._simRoundAt = 0;
    g.alive = new Set([...participants.values()].filter((p) => p.connected).map((p) => p.id));
    if (g.alive.size === 0) toastHost('참여 중인 관객이 없습니다. 참가자가 입장하면 게임에 반영됩니다.', 'warn');
    g.status = 'intermission';
    gLater(2000, beginRound);
    return true;
  };

  g.onJoin = function (p) {
    if (g.status === 'intermission' && g.round === 0 && !g.teamMode) g.alive.add(p.id);
  };

  /** 연습 모드: 라운드마다 가상 관객의 선택 시각·색깔 계획 (약 72% 정답) */
  function buildColorSimPlan() {
    const plan = [];
    const pool = g.activeColors;
    for (const p of participants.values()) {
      if (!p.isSim) continue;
      if (!g.teamMode && !g.alive.has(p.id)) continue;
      const frac = Math.random();
      const delayMs = Math.max(250, Math.round((0.5 + frac * Math.max(0.3, g.winMs / 1000 - 1.0)) * 1000));
      if (delayMs >= g.winMs - 50) continue;
      const correct = crypto.randomInt(100) < 72;
      let color = g.target;
      if (!correct) {
        const others = pool.filter((c) => c !== g.target);
        if (others.length) color = others[crypto.randomInt(others.length)];
      }
      plan.push({ id: p.id, delayMs, color });
    }
    plan.sort((a, b) => a.delayMs - b.delayMs);
    return plan;
  }
  function applyColorPick(p, color) {
    if (!p || !color || g.status !== 'round') return false;
    if (g.choices[p.id] != null) return false;
    if (!g.activeColors.includes(color)) return false;
    if (!g.teamMode && !g.alive.has(p.id)) return false;
    g.choices[p.id] = color;
    return true;
  }
  function processColorSimPlan() {
    if (!g._simPlan.length || g._simPtr >= g._simPlan.length) return;
    const elapsed = Date.now() - (g._simRoundAt || Date.now());
    while (g._simPtr < g._simPlan.length && g._simPlan[g._simPtr].delayMs <= elapsed) {
      const it = g._simPlan[g._simPtr++];
      const p = participants.get(it.id);
      if (p && p.isSim) applyColorPick(p, it.color);
    }
  }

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
    g._simRoundAt = Date.now();
    g._simPlan = buildColorSimPlan(); g._simPtr = 0;
    emitEvent('color:round', { round: g.round, target: g.target, ink: g.ink, winMs: g.winMs, deadline: g.deadline, activeColors: g.activeColors });
    broadcastAll();
    gLater(g.winMs, endRound);
  }

  g.playAction = function (type, payload, p) {
    if (type !== 'color:pick') return;
    applyColorPick(p, payload && payload.color);
    // C5: 색깔 선택 1건마다 전원 tick 하지 않는다 — g.tick의 4Hz 경량 tick으로 집계
  };

  g.tick = function () {
    if (g.status !== 'round') return;
    processColorSimPlan();
    const now = Date.now();
    if (now - (g._lastTick || 0) < 250) return;
    g._lastTick = now;
    emitTick({ t: 'color', answered: Object.keys(g.choices).length, round: g.round });
  };

  function roundResultsForPlay(rr) {
    if (!rr) return null;
    return {
      round: rr.round, target: rr.target, ink: rr.ink, correct: rr.correct, wrong: rr.wrong,
      eliminated: (rr.eliminated || []).slice(0, 10), eliminatedTotal: (rr.eliminated || []).length,
      aliveCount: rr.aliveCount, total: rr.total, answered: rr.answered
    };
  }

  function endRound() {
    if (g.status !== 'round') return;
    const D = DIFF[settings.difficulty];
    const pts = D.colorPoints;
    let correct = 0, wrong = 0;
    const newlyEliminated = [];
    // H3: 게임 진행 집계는 연결된 참가자만 기준으로 한다
    const ps = [...participants.values()].filter((p) => p.connected);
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
    const aliveCountNow = aliveConnectedCount();
    g.roundResults = {
      round: g.round, target: g.target, ink: g.ink, correct, wrong, eliminated: newlyEliminated,
      aliveCount: aliveCountNow, total: ps.length, answered: Object.keys(g.choices).length
    };
    g.status = 'intermission'; g.deadline = null;
    emitEvent('color:roundEnd', g.roundResults, true, roundResultsForPlay(g.roundResults));
    broadcastAll();
    const left = aliveCountNow;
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
        return { id: p.id, nickname: p.nickname, team: p.team, color: p.color, isSim: !!p.isSim, score: p.score, survived: g.alive.has(p.id), outRound: el ? el.round : null };
      }).sort((a, b) => (a.survived !== b.survived ? (a.survived ? -1 : 1) : ((b.outRound || 99) - (a.outRound || 99)) || b.score - a.score));
      list.forEach((r, i) => { r.rank = i + 1; });
      [100, 70, 50, 30, 20, 10].forEach((pt, i) => { if (list[i]) addScore(list[i].id, pt); });
    } else {
      list = teamScores().map((t, i) => ({ rank: i + 1, team: t.team, nickname: t.name, color: t.color, score: t.score, survived: true, outRound: null }));
    }
    g.results = list;
    g._resultMap = new Map(list.map((r) => [g.teamMode ? ('team-' + r.team) : r.id, r]));
    emitEvent('color:finish', { results: list }, true, { results: list.slice(0, 10), total: list.length });
    broadcastAll();
  }

  g.onResume = function (ms) {
    if (g.deadline) g.deadline += ms;
    if (g._simRoundAt) g._simRoundAt += ms;
  };

  /** 연습 모드: 진행 중 라운드에 합류한 가상 관객은 남은 시간 안에서 선택한다 */
  g.simOnAdd = function (newSims) {
    if (g.status !== 'round' || phase !== 'playing' || !newSims || !newSims.length) return;
    const elapsed = Date.now() - (g._simRoundAt || Date.now());
    const pool = g.activeColors;
    for (const p of newSims) {
      if (!g.teamMode && !g.alive.has(p.id)) continue;
      const delayMs = Math.max(elapsed + 150, Math.round((0.5 + Math.random() * Math.max(0.3, g.winMs / 1000 - 1.0)) * 1000));
      if (delayMs >= g.winMs - 50) continue;
      const correct = crypto.randomInt(100) < 72;
      let color = g.target;
      if (!correct) { const others = pool.filter((c) => c !== g.target); if (others.length) color = others[crypto.randomInt(others.length)]; }
      g._simPlan.push({ id: p.id, delayMs, color });
    }
    g._simPlan.sort((a, b) => a.delayMs - b.delayMs);
    g._simPtr = 0;
  };

  /** 연습 모드: 가상 관객 비우기 — 생존·탈락·선택·결과에서 즉시 제거 */
  g.simPurge = function (simIds) {
    g.eliminated = (g.eliminated || []).filter((e) => !simIds.has(e.id));
    for (const id of simIds) { g.alive.delete(id); delete g.choices[id]; }
    g._simPlan = (g._simPlan || []).filter((it) => !simIds.has(it.id));
    g._simPtr = 0;
    if (g.roundResults) {
      let correctN = 0, wrongN = 0;
      for (const ch of Object.values(g.choices)) { if (ch === g.target) correctN++; else wrongN++; }
      g.roundResults.correct = correctN; g.roundResults.wrong = wrongN;
      g.roundResults.eliminated = (g.roundResults.eliminated || []).filter((e) => !simIds.has(e.id));
      g.roundResults.eliminatedTotal = g.roundResults.eliminated.length;
      g.roundResults.total = connectedCount();
      g.roundResults.answered = Object.keys(g.choices).length;
      g.roundResults.aliveCount = aliveConnectedCount();
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !(simIds.has(r.id) && !r.isTeam)).map((r, i) => ({ ...r, rank: i + 1 }));
      g.results = filtered.length ? filtered : null;
      g._resultMap = new Map(filtered.map((r) => [g.teamMode ? ('team-' + r.team) : r.id, r]));
    }
    return false;
  };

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
      aliveCount: aliveConnectedCount(),
      eliminated: g.eliminated, roundResults: g.roundResults, results: g.results,
      totalPlayers: connectedCount()
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'color', status: g.status, round: g.round, maxRounds: g.maxRounds,
      target: g.target, ink: g.ink, activeColors: g.activeColors, winMs: g.winMs, deadline: g.deadline,
      teamMode: g.teamMode, roundResults: roundResultsForPlay(g.roundResults), results: g.results ? g.results.slice(0, 8) : null,
      totalPlayers: connectedCount()
    };
  };
  g.meSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    const mine = clientId ? g.choices[clientId] : null;
    return {
      meAlive: g.teamMode ? true : (clientId ? g.alive.has(clientId) : false),
      meChoice: mine || null,
      myResult: (p && g.status === 'finished') ? (g._resultMap.get(g.teamMode ? ('team-' + p.team) : p.id) || null) : null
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

  /** 연습 모드: 가상 관객 비우기 — 후보 풀·트랙 레인·당첨 기록에서 가상 관객 제거 */
  g.simPurge = function (simIds, simNicks) {
    const drop = (label) => !!(simNicks && simNicks.has(label));
    if (g.status === 'ready') { g.refreshPool(); return false; }
    g.pool = (g.pool || []).filter((e) => !drop(e.label));
    g.remaining = (g.remaining || []).filter((e) => !drop(e.label));
    g.drawn = (g.drawn || []).filter((e) => !drop(e.label));
    g.winners = (g.winners || []).filter((w) => !drop(w.label));
    g.lanes = (g.lanes || []).filter((l) => !drop(l.label));
    if (g.results) g.results = { winners: g.winners, lanes: g.lanes };
    g.history = (g.history || []).map((h) => ({ ...h, winners: (h.winners || []).filter((w) => !drop(w.label)) }));
    return false;
  };
  return g;
}

/* ─────────── 9. 🐶 강아지 부르기 ─────────── */

function createDog() {
  const g = {
    id: 'dog', timers: [], status: 'ready', round: 0, windowMs: 6000, endsAt: null,
    calls: {}, names: {}, colors: {}, callTotal: 0, winner: null, results: null, lastTick: 0, _lastPlayTick: 0,
    _simAcc: {}, _simBudget: 0
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.round++; g.windowMs = D.dogSec * 1000; g.endsAt = Date.now() + g.windowMs;
    g.calls = {}; g.names = {}; g.colors = {}; g.callTotal = 0; g.winner = null; g.results = null;
    g.status = 'calling'; g.lastTick = 0; g._lastPlayTick = 0; g._simAcc = {}; g._simBudget = 0;
    emitEvent('dog:start', { round: g.round, windowMs: g.windowMs, endsAt: g.endsAt });
    gLater(g.windowMs, () => { if (g.status === 'calling') finishDog(); });
    return true;
  };

  function topCallers(n) {
    return Object.keys(g.calls).map((id) => ({ id, nickname: g.names[id], color: g.colors[id], calls: g.calls[id] }))
      .sort((a, b) => b.calls - a.calls).slice(0, n);
  }

  function applyDogCall(p) {
    g.calls[p.id] = (g.calls[p.id] || 0) + 1;
    g.names[p.id] = p.nickname; g.colors[p.id] = p.color; g.callTotal++;
  }

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'dog:call' || g.status !== 'calling') return;
    if (!rateOk(socket, 'dog', 12, 1000)) return;
    applyDogCall(p);
    playMeTick(socket, { t: 'dog', myCalls: g.calls[p.id], total: g.callTotal, score: p.score });
    broadcastHostThrottled(300);
  };

  g.tick = function (dt) {
    if (g.status !== 'calling') return;
    // 연습 모드: 가상 관객이 1.2~3.0회/초 속도로 강아지를 부른다 — 초당 30회 예산으로 1,000명에서도 폭주 방지
    if (simTotal > 0) {
      const step = (typeof dt === 'number' && dt > 0) ? dt : 0.05;
      g._simBudget = Math.min(30, (g._simBudget || 0) + 30 * step);
      let called = 0;
      for (const p of participants.values()) {
        if (!p.isSim) continue;
        const rate = simRateFor(p, 1.2, 3.0);
        g._simAcc[p.id] = (g._simAcc[p.id] || 0) + rate * step;
        while (g._simAcc[p.id] >= 1) {
          g._simAcc[p.id] -= 1;
          if (g._simBudget < 1) { g._simAcc[p.id] = Math.min(g._simAcc[p.id], 0.9); break; }
          g._simBudget -= 1;
          applyDogCall(p);
          called++;
        }
      }
      if (called > 0) broadcastHostThrottled(300);
    }
    g.lastTick += dt * 1000;
    const now = Date.now();
    if (g.lastTick >= 150) {
      g.lastTick = 0;
      hostTick({ t: 'dog', status: g.status, endsAt: g.endsAt, total: g.callTotal, top: topCallers(5), round: g.round });
    }
    if (now - (g._lastPlayTick || 0) >= 250) {
      g._lastPlayTick = now;
      playTick({ t: 'dog', status: g.status, endsAt: g.endsAt, total: g.callTotal, top: topCallers(5), round: g.round });
    }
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
      const ps = [...participants.values()].filter((p) => p.connected);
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
      winner: g.winner, callTotal: g.callTotal, top: topCallers(5), totalPlayers: connectedCount(), results: g.results
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'dog', status: g.status, round: g.round, windowMs: g.windowMs, endsAt: g.endsAt,
      winner: g.winner, callTotal: g.callTotal, top: topCallers(5), totalPlayers: connectedCount()
    };
  };
  g.meSnapshot = function (clientId) {
    return { meCalls: (clientId && g.calls[clientId]) || 0 };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 관객의 호출·우승 기록을 즉시 정리 */
  g.simPurge = function (simIds) {
    for (const id of simIds) { delete g.calls[id]; delete g.names[id]; delete g.colors[id]; }
    g._simAcc = {}; g._simBudget = 0;
    let total = 0;
    for (const k of Object.keys(g.calls)) total += g.calls[k];
    g.callTotal = total;
    if (g.winner && simIds.has(g.winner.id)) g.winner = null;
    if (g.results) g.results = { winner: g.winner, top: topCallers(5), total: g.callTotal };
    return false;
  };
  return g;
}

/* ─────────── 10. 🏎️ 팀 카트 레이스 ─────────── */

function createKart() {
  const g = {
    id: 'kart', timers: [], status: 'ready', countdown: 0, elapsed: 0, laps: 3,
    racers: [], results: null, maxV: 10, tapPower: 0.9, botRate: [9, 12], botAcc: {}, _simAcc: {},
    _racerMap: new Map(), _resultMap: new Map(), _rankMap: new Map(), _top: [], _rankedIds: [],
    _lastHostFull: 0, _lastPlayTick: 0, _lastMeTick: 0, _lastStandings: 0
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.maxV = D.kartMaxV; g.tapPower = g.maxV * 0.097; g.botRate = D.kartBot;
    g.laps = 3; g.countdown = 3.2; g.elapsed = 0; g.results = null; g.botAcc = {}; g._simAcc = {};
    g.racers = buildRaceEntities(10).map((r) => ({ ...r, dist: 0, lapsDone: 0, v: 0, finishTime: null, taps: 0, rank: null }));
    g._racerMap = new Map(g.racers.map((r) => [r.id, r]));
    g._resultMap = new Map(); g._rankMap = new Map(); g._top = [];
    g._rankedIds = g.racers.map((r) => r.id);
    g._lastHostFull = 0; g._lastPlayTick = 0; g._lastMeTick = 0; g._lastStandings = 0;
    g.status = 'countdown';
    return true;
  };

  function racerIdForClient(clientId) {
    const p = clientId ? participants.get(clientId) : null;
    if (!p) return null;
    return settings.teamMode ? 'team-' + p.team : p.id;
  }

  function applyTap(r) {
    if (!r || r.finishTime != null) return;
    r.v = Math.min(g.maxV, r.v + g.tapPower);
    r.taps++;
  }

  function refreshStandings() {
    const ranked = g.racers.slice().sort((a, b) => {
      const fa = a.finishTime == null ? Infinity : a.finishTime;
      const fb = b.finishTime == null ? Infinity : b.finishTime;
      if (fa !== fb) return fa - fb;
      return b.dist - a.dist;
    });
    g._rankedIds = ranked.map((r) => r.id);
    g._rankMap = new Map();
    for (let i = 0; i < ranked.length; i++) g._rankMap.set(ranked[i].id, i + 1);
    g._top = ranked.slice(0, 5).map((r) => [r.id, round2(r.dist), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.lapsDone]);
  }

  /** C2: 호스트 전용 전체 배열 10fps 이하 + 관객 경량 요약(4Hz) + 개인 진행(5Hz) */
  function pushTicks() {
    const now = Date.now();
    if (now - g._lastHostFull >= 100) {
      g._lastHostFull = now;
      hostTickFull({
        t: 'kart', status: g.status,
        countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
        elapsed: Math.round(g.elapsed), laps: g.laps,
        racers: g.racers.map((r) => [r.id, round2(r.dist), round2(r.v), r.finishTime == null ? null : Math.round(r.finishTime), r.lapsDone, r.taps])
      });
    }
    if (now - g._lastStandings >= 200) { g._lastStandings = now; refreshStandings(); }
    if (now - g._lastPlayTick >= 250) {
      g._lastPlayTick = now;
      playTick({
        t: 'kart', status: g.status,
        countdown: Math.max(0, Math.round(g.countdown * 100) / 100),
        elapsed: Math.round(g.elapsed), laps: g.laps, total: g.racers.length, top: g._top
      });
    }
    if (now - g._lastMeTick >= 200) {
      g._lastMeTick = now;
      for (const socket of playNsp.sockets.values()) {
        const cid = socket.data.clientId;
        if (!cid) continue;
        const r = g._racerMap.get(racerIdForClient(cid));
        if (!r) continue;
        playMeTick(socket, {
          t: 'kart', dist: round2(r.dist), v: round2(r.v),
          ft: r.finishTime == null ? null : Math.round(r.finishTime),
          rank: g._rankMap.get(r.id) || null, lapsDone: r.lapsDone, taps: r.taps,
          total: g.racers.length, laps: g.laps
        });
      }
    }
  }

  g.tick = function (dt) {
    if (g.status === 'countdown') {
      g.countdown -= dt;
      if (g.countdown <= 0) { g.countdown = 0; g.status = 'racing'; g.elapsed = 0; emitEvent('kart:go', {}); }
      pushTicks();
      return;
    }
    if (g.status !== 'racing') return;
    g.elapsed += dt * 1000;
    const total = g.laps * 100;
    let finished = 0;
    const teamRates = simTotal > 0 && settings.teamMode ? computeSimTeamRates(6.0, 9.0, 10.2) : null;
    for (const r of g.racers) {
      if (r.finishTime != null) { finished++; continue; }
      if (r.isBot) {
        const rate = g.botRate[0] + (g.botRate[1] - g.botRate[0]) * idFrac(r.id);
        let acc = (g.botAcc[r.id] || 0) + rate * dt;
        let whole = Math.floor(acc);
        g.botAcc[r.id] = acc - whole;
        while (whole-- > 0) applyTap(r);
      } else if (simTotal > 0) {
        // 연습 모드: 가상 관객이 자기 카트(또는 팀 카트)를 자동 부스트
        let rate = 0;
        if (teamRates) rate = teamRates[r.team] || 0;
        else { const sp = participants.get(r.id); if (sp && sp.isSim) rate = simRateFor(sp, 6.0, 9.0); }
        if (rate > 0) {
          let acc = (g._simAcc[r.id] || 0) + rate * dt;
          let whole = Math.floor(acc);
          g._simAcc[r.id] = acc - whole;
          while (whole-- > 0) applyTap(r);
        }
      }
      r.v *= Math.exp(-dt / 0.9);
      r.dist += r.v * dt;
      r.lapsDone = Math.min(g.laps, Math.floor(r.dist / 100));
      if (r.dist >= total) { r.dist = total; r.lapsDone = g.laps; r.finishTime = g.elapsed; finished++; }
    }
    if (finished >= g.racers.length || g.elapsed > 180000) { finishKart(); return; }
    pushTicks();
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
        rank: i + 1, id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot, isSim: isSimId(r.id),
        finishTime: r.finishTime == null ? null : Math.round(r.finishTime),
        dist: Math.round(r.dist * 10) / 10, lapsDone: r.lapsDone, taps: r.taps
      };
    });
    g._resultMap = new Map(g.results.map((r) => [r.id, r]));
    refreshStandings();
    emitEvent('kart:finish', { results: g.results, total: g.results.length }, true, { results: g.results.slice(0, 10), total: g.results.length });
    broadcastAll();
  }

  g.playAction = function (type, payload, p, socket) {
    if (g.status !== 'racing' || type !== 'boost') return;
    if (!rateOk(socket, 'kart', 25, 1000)) return;
    const r = g._racerMap.get(settings.teamMode ? 'team-' + p.team : p.id);
    if (r) applyTap(r);
  };

  g.action = function (type, payload) {
    if (type === 'boost') {
      if (g.status !== 'racing') { toastHost('레이스 중에만 부스트를 사용할 수 있습니다.', 'warn'); return; }
      let r = payload && payload.racerId ? g._racerMap.get(payload.racerId) : null;
      if (!r) r = g._racerMap.get(g._rankedIds[0]) || g.racers[0];
      if (r) applyTap(r);
    } else if (type === 'end') {
      if (g.status === 'racing' || g.status === 'countdown') finishKart();
    }
  };

  const racerInfo = (r) => ({ id: r.id, name: r.name, color: r.color, isTeam: r.isTeam, isBot: r.isBot, team: r.team || null });

  g.hostSnapshot = function () {
    return { id: 'kart', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed), laps: g.laps, maxV: g.maxV, results: g.results, racers: g.racers.map(racerInfo) };
  };
  g.playSnapshot = function () {
    return {
      id: 'kart', status: g.status, countdown: Math.max(0, g.countdown), elapsed: Math.round(g.elapsed), laps: g.laps,
      total: g.racers.length,
      results: g.results ? g.results.slice(0, 10) : null,
      resultsTotal: g.results ? g.results.length : 0
    };
  };
  g.meSnapshot = function (clientId) {
    const rid = racerIdForClient(clientId);
    const r = rid ? g._racerMap.get(rid) : null;
    return {
      myRacerId: rid,
      myRacer: r ? { dist: round2(r.dist), v: round2(r.v), ft: r.finishTime == null ? null : Math.round(r.finishTime), lapsDone: r.lapsDone, taps: r.taps, rank: g._rankMap.get(r.id) || null } : null,
      myResult: rid ? (g._resultMap.get(rid) || null) : null
    };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 카트와 결과를 제거하고, 남은 카트가 없으면 게임을 로비로 되돌린다 */
  g.simPurge = function (simIds) {
    let resetNeeded = false;
    g._simAcc = {};
    if (Array.isArray(g.racers) && g.racers.length) {
      const before = g.racers.length;
      g.racers = g.racers.filter((r) => !simIds.has(r.id));
      if (g.racers.length !== before) {
        g._racerMap = new Map(g.racers.map((r) => [r.id, r]));
        g._rankedIds = g._rankedIds.filter((id) => g._racerMap.has(id));
        if (g.racers.length === 0) {
          if (g.status === 'countdown' || g.status === 'racing') resetNeeded = true;
        } else {
          refreshStandings();
        }
      }
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      if (filtered.length === 0) resetNeeded = true;
      g.results = filtered;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
      refreshStandings();
    }
    return resetNeeded;
  };
  return g;
}

/* ─────────── 11. ❄️ 눈싸움 ─────────── */

function createSnow() {
  const g = {
    id: 'snow', timers: [], status: 'ready', elapsed: 0, maxTime: 80000,
    entities: [], results: null, koOrder: [], hitCount: 0, lastTick: 0, botAcc: {}, _simAcc: {}, _simBudget: 0,
    _entMap: new Map(), _resultMap: new Map(), _aliveCount: 0,
    _lastHostFull: 0, _lastPlayTick: 0, _lastMeTick: 0
  };

  g.start = function () {
    const D = DIFF[settings.difficulty];
    clearGameTimers(g);
    g.elapsed = 0; g.results = null; g.koOrder = []; g.hitCount = 0; g.lastTick = 0; g.botAcc = {}; g._simAcc = {}; g._simBudget = 0;
    g._resultMap = new Map(); g._lastHostFull = 0; g._lastPlayTick = 0; g._lastMeTick = 0;
    g.maxTime = D.snowMaxMs;
    g.entities = buildRaceEntities(8).map((e) => ({ ...e, hp: 100, maxHp: 100, alive: true, koAt: null, thrown: 0, hitDealt: 0 }));
    g._entMap = new Map(g.entities.map((e) => [e.id, e]));
    g._aliveCount = g.entities.length;
    g.status = 'playing';
    return true;
  };

  function entIdForClient(clientId) {
    const p = clientId ? participants.get(clientId) : null;
    if (!p) return null;
    return settings.teamMode ? 'team-' + p.team : p.id;
  }

  function aliveList() { return g.entities.filter((e) => e.alive); }

  /** H3/C2: 전체 배열 tick 제거 — 호스트 전용 10fps 전체, 관객은 경량 요약(4Hz) + 개인(5Hz) */
  function pushTicks(force) {
    const now = Date.now();
    if (force || now - g._lastHostFull >= 100) {
      g._lastHostFull = now;
      hostTickFull({
        t: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime, aliveCount: g._aliveCount,
        entities: g.entities.map((e) => [e.id, Math.round(e.hp), e.alive ? 1 : 0])
      });
    }
    if (now - g._lastPlayTick >= 250) {
      g._lastPlayTick = now;
      playTick({ t: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime, aliveCount: g._aliveCount, total: g.entities.length });
    }
    if (now - g._lastMeTick >= 200) {
      g._lastMeTick = now;
      for (const socket of playNsp.sockets.values()) {
        const cid = socket.data.clientId;
        if (!cid) continue;
        const ent = g._entMap.get(entIdForClient(cid));
        if (!ent) continue;
        playMeTick(socket, {
          t: 'snow', hp: Math.round(ent.hp), alive: ent.alive,
          aliveCount: g._aliveCount, elapsed: Math.round(g.elapsed)
        });
      }
    }
  }

  /** O(1) 랜덤 타겟팅 (기존 전체 filter/randChoice O(N) 제거) */
  function pickTarget(from) {
    if (g._aliveCount <= 1) return null;
    const ents = g.entities;
    const n = ents.length;
    if (!n) return null;
    for (let tries = 0; tries < 12; tries++) {
      const cand = ents[crypto.randomInt(n)];
      if (cand.alive && cand.id !== from.id) return cand;
    }
    for (let i = 0; i < n; i++) { const cand = ents[i]; if (cand.alive && cand.id !== from.id) return cand; }
    return null;
  }

  function throwSnow(from, player) {
    if (g.status !== 'playing') return;
    const to = pickTarget(from);
    if (!to) return;
    const D = DIFF[settings.difficulty];
    const dmg = D.snowDmg[0] + crypto.randomInt(D.snowDmg[1] - D.snowDmg[0] + 1);
    to.hp = Math.max(0, to.hp - dmg);
    from.thrown++; from.hitDealt += dmg; g.hitCount++;
    if (player) addScore(player.id, 2);
    let ko = false;
    if (to.hp <= 0 && to.alive) {
      to.alive = false; to.koAt = Math.round(g.elapsed); g.koOrder.push(to.id); ko = true; g._aliveCount = Math.max(0, g._aliveCount - 1);
    }
    // C5: 눈싸움 타격은 호스트 전용 이벤트(무대 연출용)
    emitEvent('snow:hit', { from: from.id, to: to.id, dmg, hp: Math.round(to.hp), ko, koCount: g.koOrder.length, aliveCount: g._aliveCount }, false);
    broadcastHostThrottled(300);
    if (g._aliveCount <= 1 && g.status === 'playing') {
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
    // 연습 모드: 가상 관객(또는 가상 관객이 속한 팀)이 자동으로 눈덩이를 던진다 — 초당 방출 예산(40회)으로 1,000명에서도 폭주 방지
    if (simTotal > 0) {
      const teamRates = settings.teamMode ? computeSimTeamRates(1.0, 1.8, 3.0) : null;
      const teamMembers = teamRates ? simTeamMembers() : null;
      g._simBudget = Math.min(40, (g._simBudget || 0) + 40 * dt);
      for (const e of g.entities) {
        if (!e.alive || e.isBot) continue;
        let rate = 0; let thrower = null; let members = null;
        if (teamRates) { rate = teamRates[e.team] || 0; members = teamMembers ? teamMembers[e.team] : null; }
        else { const sp = participants.get(e.id); if (sp && sp.isSim) { rate = simRateFor(sp, 1.0, 1.8); thrower = sp; } }
        if (rate <= 0) continue;
        g._simAcc[e.id] = (g._simAcc[e.id] || 0) + rate * dt;
        while (g._simAcc[e.id] >= 1) {
          g._simAcc[e.id] -= 1;
          if (g._simBudget < 1) { g._simAcc[e.id] = Math.min(g._simAcc[e.id], 0.9); break; }
          g._simBudget -= 1;
          const who = members && members.length ? members[crypto.randomInt(members.length)] : thrower;
          throwSnow(e, who || null);
          if (g.status !== 'playing') break;
        }
        if (g.status !== 'playing') break;
      }
      if (g.status !== 'playing') return;
    }
    if (g.elapsed >= g.maxTime) { finishSnow(); return; }
    pushTicks(false);
  };

  g.playAction = function (type, payload, p, socket) {
    if (type !== 'snow:throw' || g.status !== 'playing') return;
    if (!rateOk(socket, 'snow', 7, 1000)) return;
    const ent = g._entMap.get(settings.teamMode ? 'team-' + p.team : p.id);
    if (ent && ent.alive) throwSnow(ent, p);
  };

  g.action = function (type) {
    if (type === 'snow:end' && (g.status === 'playing' || g.status === 'ending')) finishSnow();
  };

  function finishSnow() {
    if (g.status === 'finished') return;
    g.status = 'finished'; phase = 'finished'; pausedAt = null; clearGameTimers(g);
    const koIdx = new Map();
    for (let i = 0; i < g.koOrder.length; i++) koIdx.set(g.koOrder[i], i);
    const ranked = g.entities.slice().sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive) return b.hp - a.hp || b.hitDealt - a.hitDealt;
      return (koIdx.get(b.id) || 0) - (koIdx.get(a.id) || 0);
    });
    const pts = [120, 80, 50, 30, 20, 10];
    g.results = ranked.map((e, i) => {
      e.rank = i + 1;
      awardEntity(e, i < pts.length ? pts[i] : 5);
      return {
        rank: i + 1, id: e.id, name: e.name, color: e.color, isTeam: e.isTeam, isBot: e.isBot, isSim: isSimId(e.id),
        team: e.team || null, hp: Math.round(e.hp), alive: e.alive, koAt: e.koAt, thrown: e.thrown, hitDealt: e.hitDealt
      };
    });
    g._resultMap = new Map(g.results.map((r) => [r.id, r]));
    emitEvent('snow:finish', { results: g.results, total: g.results.length }, true, { results: g.results.slice(0, 10), total: g.results.length });
    broadcastAll();
  }

  const entInfo = (e) => ({ id: e.id, name: e.name, color: e.color, isTeam: e.isTeam, isBot: e.isBot, team: e.team || null });

  g.hostSnapshot = function () {
    return { id: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime, aliveCount: g._aliveCount, results: g.results, entities: g.entities.map(entInfo) };
  };
  g.playSnapshot = function () {
    return {
      id: 'snow', status: g.status, elapsed: Math.round(g.elapsed), maxTime: g.maxTime,
      aliveCount: g._aliveCount, total: g.entities.length,
      results: g.results ? g.results.slice(0, 8) : null
    };
  };
  g.meSnapshot = function (clientId) {
    const myId = entIdForClient(clientId);
    const me = myId ? g._entMap.get(myId) : null;
    return {
      myId,
      myHp: me ? Math.round(me.hp) : null,
      myAlive: me ? me.alive : null,
      myResult: myId ? (g._resultMap.get(myId) || null) : null
    };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 눈사람과 결과를 제거하고, 남은 눈사람이 없으면 게임을 로비로 되돌린다 */
  g.simPurge = function (simIds) {
    let resetNeeded = false;
    g._simAcc = {}; g._simBudget = 0;
    if (Array.isArray(g.entities) && g.entities.length) {
      const before = g.entities.length;
      g.entities = g.entities.filter((e) => !simIds.has(e.id));
      if (g.entities.length !== before) {
        g._entMap = new Map(g.entities.map((e) => [e.id, e]));
        g._aliveCount = g.entities.filter((e) => e.alive).length;
        g.koOrder = g.koOrder.filter((id) => !simIds.has(id));
        if (g.entities.length === 0 && (g.status === 'playing' || g.status === 'ending')) resetNeeded = true;
      }
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      if (filtered.length === 0) resetNeeded = true;
      g.results = filtered;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
    }
    return resetNeeded;
  };
  return g;
}

/* ─────────── 12. 🎳 볼링 ─────────── */

function createBowling() {
  const g = {
    id: 'bowling', timers: [], status: 'ready', players: [], queue: [], qi: 0,
    current: null, results: null, rollIntervalMs: 3000, _resultMap: new Map()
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
        rank: i + 1, id: pl.id, name: pl.name, color: pl.color, isTeam: pl.isTeam, isBot: pl.isBot, isSim: isSimId(pl.id),
        team: pl.team, rolls: pl.rolls, score: pl.score,
        strike: pl.rolls[0] === 10, spare: pl.rolls.length === 2 && pl.score === 10
      };
    });
    g._resultMap = new Map(g.results.map((r) => [r.id, r]));
    emitEvent('bowling:finish', { results: g.results }, true, { results: g.results.slice(0, 10), total: g.results.length });
    broadcastAll();
  }

  g.action = function (type) {
    if (type === 'bowling:end' && g.status === 'rolling') finishBowling();
  };

  g.hostSnapshot = function () {
    return {
      id: 'bowling', status: g.status,
      players: g.players.map((p) => ({ id: p.id, name: p.name, color: p.color, isTeam: p.isTeam, isBot: p.isBot, isSim: isSimId(p.id) })),
      current: g.current, results: g.results,
      progress: { done: Math.min(g.qi, g.queue.length), total: g.queue.length }
    };
  };
  g.playSnapshot = function () {
    return {
      id: 'bowling', status: g.status, playerCount: g.players.length,
      results: g.results ? g.results.slice(0, 8) : null
    };
  };
  g.meSnapshot = function (clientId) {
    const p = clientId ? participants.get(clientId) : null;
    const myEntId = p ? (settings.teamMode ? 'team-' + p.team : p.id) : null;
    return { myResult: (myEntId && g.status === 'finished') ? (g._resultMap.get(myEntId) || null) : null };
  };

  /** 연습 모드: 가상 관객 비우기 — 가상 선수의 투구·차례·결과를 즉시 제거 */
  g.simPurge = function (simIds) {
    let resetNeeded = false;
    const before = g.players.length;
    g.players = g.players.filter((pl) => !simIds.has(pl.id));
    if (g.players.length !== before) {
      const processed = g.queue.slice(0, g.qi).filter((q) => !simIds.has(q.playerId));
      const rest = g.queue.slice(g.qi).filter((q) => !simIds.has(q.playerId));
      g.queue = processed.concat(rest);
      g.qi = processed.length;
      if (g.current && simIds.has(g.current.playerId)) g.current = null;
    }
    if (Array.isArray(g.results)) {
      const filtered = g.results.filter((r) => !simIds.has(r.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      if (filtered.length === 0) resetNeeded = true;
      g.results = filtered;
      g._resultMap = new Map(filtered.map((r) => [r.id, r]));
    }
    if (g.status === 'rolling' && g.players.length === 0) resetNeeded = true;
    return resetNeeded;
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
    const v = patch.namesPool.slice(0, 5000);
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
  // 초성 퀴즈: 장르·난이도·섞기·제한시간은 게임을 리셋하지 않는다 — 누적 점수·기록을 지키고 덱만 새로 만든다
  let csSettingsChanged = false;
  if ('csGenre' in patch && ['all', ...CS_GENRE_KEYS].includes(patch.csGenre) && patch.csGenre !== settings.csGenre) {
    settings.csGenre = patch.csGenre; csSettingsChanged = true;
  }
  if ('csDifficulty' in patch && ['all', ...CS_DIFF_KEYS].includes(patch.csDifficulty) && patch.csDifficulty !== settings.csDifficulty) {
    settings.csDifficulty = patch.csDifficulty; csSettingsChanged = true;
  }
  if ('csShuffle' in patch && typeof patch.csShuffle === 'boolean' && patch.csShuffle !== settings.csShuffle) {
    settings.csShuffle = patch.csShuffle; csSettingsChanged = true;
  }
  if ('csTimeSec' in patch) {
    const sec = clampInt(patch.csTimeSec, CS_MIN_SEC, CS_MAX_SEC);
    if (sec !== settings.csTimeSec) { settings.csTimeSec = sec; csSettingsChanged = true; }
  }

  if (structural) {
    stopGame();
    phase = 'lobby'; pausedAt = null;
    game = createGame(settings.game);
  } else if (csSettingsChanged && game && game.id === 'chosung' && game.onSettingsChange) {
    try { game.onSettingsChange(patch); } catch (e) { console.error('chosung settings error:', e); }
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

// H4: HOST_KEY가 설정된 경우에만 호스트 네임스페이스에 인증 미들웨어 적용 (미설정 시 열어 둠)
if (HOST_KEY) {
  hostNsp.use((socket, next) => {
    if (hostSocketAuthorized(socket)) return next();
    const err = new Error('호스트 키가 필요합니다.');
    err.data = { code: 'HOST_KEY_REQUIRED' };
    return next(err);
  });
}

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

  // 연습 모드 — 인증된 /host 네임스페이스에서만 처리( /play 소켓에는 리스너가 없음)
  socket.on('host:simAdd', (msg) => {
    if (!rateOk(socket, 'simAdd', 12, 1000)) return;
    try { addSimParticipants(msg && msg.count); } catch (e) { console.error('sim add error:', e); }
  });
  socket.on('host:simClear', () => {
    if (!rateOk(socket, 'simClear', 12, 1000)) return;
    try { clearSimParticipants(); } catch (e) { console.error('sim clear error:', e); }
  });

  socket.on('host:action', (msg) => {
    if (!msg || !game || !game.action) return;
    if (!rateOk(socket, 'action:' + String(msg.type || ''), 80, 1000)) return;
    try { game.action(String(msg.type || ''), msg.payload || {}, socket); } catch (e) { console.error('host action error:', e); }
  });

  socket.on('host:scoreReset', () => {
    for (const p of participants.values()) p.score = 0;
    if (game && game.onScoreReset) { try { game.onScoreReset(); } catch (e) { /* ignore */ } }
    broadcastAll();
  });

  socket.on('host:participantsClear', () => {
    const simIds = new Set();
    for (const p of participants.values()) {
      if (p._ghostTimer) clearTimeout(p._ghostTimer);
      if (p.isSim) simIds.add(p.id);
    }
    let resetNeeded = false;
    if (simIds.size && game && game.simPurge) { try { resetNeeded = !!game.simPurge(simIds, new Set()); } catch (e) { console.error('sim clear error:', e); } }
    participants.clear();
    simNameSeq = 0;
    simTotal = 0;
    for (const s of playNsp.sockets.values()) {
      s.data.clientId = null;
      s.emit('kicked');
    }
    if (resetNeeded) { resetGame(); return; }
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

// H3: 끊긴 참가자는 connected=false로 표시하고, 재접속 유예(DISCONNECT_GRACE_MS)가 지나면 정리
function scheduleGhostCleanup(cid, p) {
  if (!p || p.isSim) return; // 연습용 가상 관객은 유령 정리 대상에서 제외
  if (p._ghostTimer) clearTimeout(p._ghostTimer);
  p._ghostTimer = setTimeout(() => {
    p._ghostTimer = null;
    const cur = participants.get(cid);
    if (cur === p && !p.connected && !p.isSim) {
      participants.delete(cid);
      broadcastAllThrottled(300);
    }
  }, DISCONNECT_GRACE_MS);
  if (p._ghostTimer && p._ghostTimer.unref) p._ghostTimer.unref();
}

playNsp.on('connection', (socket) => {
  socket.data.rl = {};
  // H6: games 메타는 접속 시 `meta`로 1회만 전송 — state에는 넣지 않는다
  socket.emit('meta', { games: GAMES });
  sendStateToSocket(socket);

  socket.on('play:join', (msg, ack) => {
    const reply = (o) => { if (typeof ack === 'function') { try { ack(o); } catch (e) { /* ignore */ } } };
    try {
      let cid = validateClientId(msg && msg.clientId) || ('c-' + crypto.randomBytes(6).toString('hex'));
      // 가상 관객 id(sim- 접두)는 실제 관객이 사칭하거나 가로챌 수 없다
      if (/^sim-/.test(cid) || (participants.get(cid) && participants.get(cid).isSim)) cid = 'c-' + crypto.randomBytes(6).toString('hex');
      let nickname = sanitizeNick(msg && msg.nickname);
      if (!nickname) { reply({ ok: false, error: '닉네임을 입력하세요.' }); return; }

      if (socket.data.clientId && socket.data.clientId !== cid) {
        const oldP = participants.get(socket.data.clientId);
        if (oldP && oldP.socketId === socket.id) {
          oldP.connected = false; oldP.disconnectedAt = Date.now();
          scheduleGhostCleanup(oldP.id, oldP);
        }
      }
      let p = participants.get(cid);
      if (!p) {
        nickname = uniqueNickname(nickname, cid);
        p = {
          id: cid, nickname, team: null, score: 0,
          color: PALETTE[participants.size % PALETTE.length],
          socketId: socket.id, connected: true, joinedAt: Date.now(), disconnectedAt: null, _ghostTimer: null
        };
        participants.set(cid, p);
      } else {
        if (p._ghostTimer) { clearTimeout(p._ghostTimer); p._ghostTimer = null; }
        if (p.nickname !== nickname) p.nickname = uniqueNickname(nickname, cid);
        p.socketId = socket.id; p.connected = true; p.disconnectedAt = null;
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
      // 입장한 본인에게는 즉시 상태를 보내고, 전원 방송은 300ms 코얼레싱
      sendStateToSocket(socket);
      broadcastAllThrottled(300);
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
    // C3: 전역 토큰 버킷(초당 20건)을 통과한 것만 방송 + 관객에게는 volatile
    if (!takeDanmakuToken()) return;
    let text = String((msg && msg.text) || '').replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 60);
    if (!text) return;
    const item = { id: ++danmakuSeq, text, nickname: p.nickname, color: p.color, ts: Date.now() };
    danmakuItems.push(item);
    if (danmakuItems.length > 80) danmakuItems.shift();
    hostNsp.emit('danmaku', item);
    playNsp.volatile.emit('danmaku', item);
  });

  socket.on('disconnect', () => {
    const cid = socket.data.clientId;
    if (cid) {
      const p = participants.get(cid);
      if (p && p.socketId === socket.id) {
        p.connected = false; p.disconnectedAt = Date.now();
        scheduleGhostCleanup(cid, p);
        broadcastAllThrottled(300);
      }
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
  if (HOST_KEY) console.log('🔒 HOST_KEY 설정됨 — /host 는 키 인증이 필요합니다.');
  else console.log('⚠️ HOST_KEY 미설정 — /host 가 누구에게나 열려 있습니다. 운영 시 HOST_KEY 환경변수를 설정하세요.');
});

module.exports = { app, server, io };
