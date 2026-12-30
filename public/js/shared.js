/* Shared constants & helpers for host + play clients */
window.QRR = window.QRR || { stages: {} };
(function (Q) {
  'use strict';

  Q.PALETTE = [
    '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
    '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
    '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#fb7185',
    '#0d9488', '#7c3aed', '#b45309', '#be123c', '#1d4ed8', '#4d7c0f'
  ];

  Q.GAMES = [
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

  Q.DIFFICULTIES = [
    { id: 'easy', label: '쉬움', emoji: '🌿' },
    { id: 'normal', label: '보통', emoji: '⚡' },
    { id: 'hard', label: '어려움', emoji: '🔥' }
  ];

  Q.COLORS = [
    { id: 'red', name: '빨강', hex: '#ef4444' },
    { id: 'blue', name: '파랑', hex: '#3b82f6' },
    { id: 'green', name: '초록', hex: '#22c55e' },
    { id: 'yellow', name: '노랑', hex: '#facc15' },
    { id: 'purple', name: '보라', hex: '#a855f7' },
    { id: 'orange', name: '주황', hex: '#f97316' }
  ];

  Q.gameById = function (id) {
    return Q.GAMES.find(function (g) { return g.id === id; }) || Q.GAMES[0];
  };
  Q.colorById = function (id) {
    return Q.COLORS.find(function (c) { return c.id === id; }) || null;
  };
  Q.teamName = function (n) { return n + '팀'; };
  Q.teamColor = function (n) { return Q.PALETTE[(Math.max(1, n) - 1) % Q.PALETTE.length]; };

  /* ---------------- inline SVG icon system (cyber HUD) ---------------- */
  /* Lucide-style 24px stroke icons — crisp, lightweight, scalable. */
  var ICONS = {
    /* games (12) */
    rowing: '<path d="M2 16.5c1.6 0 1.6-1.2 3.2-1.2s1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2"/><path d="M2 20.5c1.6 0 1.6-1.2 3.2-1.2s1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2"/><path d="m5 13 10-10"/><path d="m13.5 2.5 2.5 2.5"/><path d="m3.5 11.5 2.5 2.5"/>',
    lotto: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none"/>',
    ox: '<circle cx="7.5" cy="12" r="4.5"/><path d="m15 8.5 5 7M20 8.5l-5 7"/>',
    chosung: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    balloon: '<path d="M12 3a6.5 6.5 0 0 0-6.5 6.5c0 3.1 2.4 5.2 4.5 6.5h4c2.1-1.3 4.5-3.4 4.5-6.5A6.5 6.5 0 0 0 12 3Z"/><path d="m10.5 16 1.5 2 1.5-2"/><path d="M12 18v3"/>',
    ten: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/>',
    color: '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.83-.44-1.12-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.56-2.5 5.56-5.55C21.97 6.01 17.46 2 12 2Z"/>',
    racing: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    dog: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><circle cx="4" cy="9" r="1.8"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.06c-.65-1.59-2.4-2.85-3.5-4.4A5 5 0 0 1 9 10Z"/>',
    kart: '<path d="M5 17H3v-5l2-1 2-5h7l2 5h3a2 2 0 0 1 2 2v4h-2"/><circle cx="7.5" cy="17" r="2.5"/><circle cx="17.5" cy="17" r="2.5"/><path d="M10 17h5"/>',
    snow: '<line x1="2" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="22"/><path d="m20 16-4-4 4-4"/><path d="m4 8 4 4-4 4"/><path d="m16 4-4 4-4-4"/><path d="m8 20 4-4 4 4"/>',
    bowling: '<path d="M10 5.5a2 2 0 1 1 4 0c0 2.2 2 4 2 7.5 0 2.6-1 3.8-1 6H9c0-2.2-1-3.4-1-6 0-3.5 2-5.3 2-7.5Z"/><path d="M7.5 21.5h9"/><circle cx="10.6" cy="9" r=".8" fill="currentColor" stroke="none"/><circle cx="13.4" cy="9" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="11.5" r=".8" fill="currentColor" stroke="none"/>',
    /* ui chrome */
    play: '<polygon points="6 4 20 12 6 20 6 4"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    next: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M20 20h.01M17 20v.01M20 17h.01"/>',
    fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    team: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    crown: '<path d="m2 8 5 5 5-8 5 8 5-5-2 11H4L2 8Z"/><path d="M4 19h16"/>',
    medal: '<circle cx="12" cy="15" r="5"/><path d="M8.5 10.5 5 3h4l2.5 5.5M15.5 10.5 19 3h-4l-2.5 5.5"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    circleCheck: '<circle cx="12" cy="12" r="9"/><path d="m8.4 12.4 2.5 2.5 4.7-5.6"/>',
    circleX: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5Z"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    sound: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    hint: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2Z"/>',
    reveal: '<path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 17v4M17 19h4M5 3v4M3 5h4"/>',
    broadcast: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    chevron: '<polyline points="9 18 15 12 9 6"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>'
  };
  var GAME_ICON_IDS = { rowing: 'rowing', lotto: 'lotto', ox: 'ox', chosung: 'chosung', balloon: 'balloon', ten: 'ten', color: 'color', racing: 'racing', dog: 'dog', kart: 'kart', snow: 'snow', bowling: 'bowling' };
  Q.icon = function (name, cls) {
    var body = ICONS[name] || ICONS.sparkles;
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  };
  Q.gameIcon = function (id, cls) { return Q.icon(GAME_ICON_IDS[id] || 'trophy', cls); };
  Q.diffIcon = function (id, cls) { return Q.icon(id === 'easy' ? 'leaf' : id === 'hard' ? 'flame' : 'zap', cls); };

  /* ---------------- utils ---------------- */
  var U = Q.utils = {};

  U.clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.easeOutCubic = function (t) { t = U.clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); };
  U.easeInOutQuad = function (t) { t = U.clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  U.easeOutBack = function (t) {
    t = U.clamp(t, 0, 1);
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  U.rand = function (a, b) { return a + Math.random() * (b - a); };
  U.randInt = function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); };
  U.pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  U.shuffle = function (arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  U.mulberry32 = function (seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  U.hexToRgb = function (hex) {
    hex = (hex || '#000000').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  U.rgba = function (hex, a) {
    var c = U.hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  };
  U.shade = function (hex, pct) {
    var c = U.hexToRgb(hex);
    var f = function (v) { return U.clamp(Math.round(pct >= 0 ? v + (255 - v) * pct : v * (1 + pct)), 0, 255); };
    return 'rgb(' + f(c[0]) + ',' + f(c[1]) + ',' + f(c[2]) + ')';
  };
  U.roundRect = function (ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  U.formatTime = function (ms) {
    if (ms == null || !isFinite(ms)) return '—';
    return (ms / 1000).toFixed(3) + '초';
  };
  U.escapeHtml = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.truncate = function (s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };
  U.uid = function () {
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  };
  U.clientId = function () {
    try {
      var k = 'qrr-client-id';
      var v = localStorage.getItem(k);
      if (!v) { v = 'c-' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(k, v); }
      return v;
    } catch (e) {
      return 'c-' + Math.random().toString(36).slice(2);
    }
  };

  /** Shared podium overlay HTML (sizes scale with the --su custom property) */
  U.podiumHtml = function (opts) {
    opts = opts || {};
    var top = opts.top || [];
    function get(r) { return top.filter(function (x) { return x.rank === r; })[0]; }
    function col(r) {
      var x = get(r);
      if (!x) return '';
      var cls = r === 1 ? 'first' : r === 2 ? 'second' : 'third';
      var medal = Q.icon(r === 1 ? 'crown' : 'medal');
      return '<div class="podium-col ' + cls + ' rank-' + r + '">' +
        '<div class="p-medal">' + medal + '</div>' +
        '<div class="p-name" style="color:' + (x.color || '#ffffff') + '">' + U.escapeHtml(x.name) + '</div>' +
        '<div class="p-detail">' + U.escapeHtml(x.detail || '') + '</div>' +
        '<div class="p-base">' + r + '</div></div>';
    }
    var cols = (top.length === 1) ? col(1) : (col(2) + col(1) + col(3));
    return '<div class="podium-wrap" data-podium>' +
      '<div class="podium-title">' + U.escapeHtml(opts.title || '결과') + '</div>' +
      (opts.subtitle ? '<div class="podium-sub">' + U.escapeHtml(opts.subtitle) + '</div>' : '') +
      '<div class="podium">' + cols + '</div>' +
      (opts.fullLabel ? '<button class="podium-btn" data-podium-full>' + Q.icon('list') + '<span>' + U.escapeHtml(opts.fullLabel) + '</span></button>' : '') +
      '</div>';
  };

  /** Full-bleed 1600x900 logical canvas inside a container */
  U.makeStageCanvas = function (container) {
    var canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    container.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var W = 1600, H = 900;
    function resize() {
      var rect = container.getBoundingClientRect();
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var scale = Math.max(0.3, (rect.width || 1280) / W) * dpr;
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
      ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      container.style.setProperty('--su', ((rect.width || 1280) / W) + 'px');
    }
    resize();
    var ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(container);
    }
    return {
      canvas: canvas, ctx: ctx, W: W, H: H, resize: resize,
      destroy: function () { if (ro) ro.disconnect(); canvas.remove(); }
    };
  };

  U.pointerLogical = function (canvas, ev) {
    var rect = canvas.getBoundingClientRect();
    var cx = (ev.touches && ev.touches[0]) ? ev.touches[0].clientX : ev.clientX;
    var cy = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : ev.clientY;
    return { x: (cx - rect.left) / rect.width * 1600, y: (cy - rect.top) / rect.height * 900 };
  };

  /* Tiny WebAudio synth for stage sound effects (no assets needed) */
  Q.sfx = (function () {
    var actx = null;
    var enabled = true;
    function ac() {
      if (!enabled) return null;
      try {
        if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
        if (actx.state === 'suspended') actx.resume();
        return actx;
      } catch (e) { return null; }
    }
    function tone(freq, dur, type, vol, delay, slideTo) {
      var a = ac(); if (!a) return;
      var t0 = a.currentTime + (delay || 0);
      var o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function noise(dur, vol) {
      var a = ac(); if (!a) return;
      var len = Math.floor(a.sampleRate * dur);
      var buf = a.createBuffer(1, len, a.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = a.createBufferSource(); src.buffer = buf;
      var g = a.createGain(); g.gain.value = vol || 0.1;
      src.connect(g); g.connect(a.destination); src.start();
    }
    return {
      setEnabled: function (v) { enabled = !!v; },
      tap: function () { tone(520 + Math.random() * 120, 0.06, 'triangle', 0.05); },
      pop: function () { tone(700, 0.09, 'square', 0.07, 0, 200); noise(0.08, 0.05); },
      correct: function () { tone(660, 0.12, 'triangle', 0.1); tone(880, 0.16, 'triangle', 0.1, 0.1); tone(1320, 0.22, 'triangle', 0.09, 0.2); },
      wrong: function () { tone(220, 0.25, 'sawtooth', 0.07, 0, 110); },
      tick: function () { tone(880, 0.05, 'square', 0.05); },
      go: function () { tone(990, 0.3, 'square', 0.1); },
      win: function () {
        [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.25, 'triangle', 0.11, i * 0.12); });
        noise(0.35, 0.06);
      },
      whoosh: function () { noise(0.25, 0.06); },
      click: function () { tone(1000, 0.03, 'square', 0.04); },
      popper: function () { tone(300, 0.1, 'sine', 0.08, 0, 900); noise(0.12, 0.05); }
    };
  })();
})(window.QRR);
