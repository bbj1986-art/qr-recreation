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
      var medal = r === 1 ? '🥇' : r === 2 ? '🥈' : '🥉';
      return '<div class="podium-col ' + cls + '">' +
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
      (opts.fullLabel ? '<button class="podium-btn" data-podium-full>' + U.escapeHtml(opts.fullLabel) + '</button>' : '') +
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
