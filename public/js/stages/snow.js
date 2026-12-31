/* ❄️ 눈싸움 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.snow = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let order = [];
    let shown = [];          // 실제로 그리는 대상 (1,000명일 때는 상위 48명)
    let layout = new Map();
    let live = new Map();    // id -> {hp, alive, flash, shake, throwT}
    let elapsed = 0, maxTime = 80000, status = 'ready';
    let aliveCount = 0, topList = [];
    let shownAt = 0;
    const MAX_SHOW = 48;
    let projectiles = [], particles = [], floaters = [], confetti = [];
    let flakes = [];
    let podiumShown = false, resultsShown = null;
    let raf = null, lastTs = 0, time = 0;

    for (let i = 0; i < 110; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 2 + Math.random() * 3.4, vy: 40 + Math.random() * 70, drift: (Math.random() - .5) * 40, phase: Math.random() * 6 });

    function computeLayout() {
      layout = new Map();
      const n = shown.length; if (!n) return;
      const cx = 800, cy = 520;
      const rx = Math.min(560, 260 + n * 12), ry = Math.min(240, 140 + n * 12);
      const s = U.clamp(11 / Math.sqrt(n + 2), 0.55, 1.35);
      shown.forEach((e, i) => {
        const ang = Math.PI + (i / n) * Math.PI * 2;
        const x = cx + Math.cos(ang) * rx;
        const y = cy + Math.sin(ang) * ry + 44;
        layout.set(e.id, { x, y, s, dir: x < cx ? 1 : -1 });
      });
    }

    function refreshShown(force) {
      if (!order.length) { shown = []; layout = new Map(); return; }
      if (order.length <= MAX_SHOW) {
        if (force || shown.length !== order.length) { shown = order.slice(); computeLayout(); }
        return;
      }
      if (!force && time - shownAt < 1.0 && shown.length) return;
      shownAt = time;
      shown = order.slice().sort((a, b) => {
        const la = live.get(a.id) || {}, lb = live.get(b.id) || {};
        return ((lb.alive ? 1 : 0) - (la.alive ? 1 : 0)) || ((lb.hp || 0) - (la.hp || 0));
      }).slice(0, MAX_SHOW);
      computeLayout();
    }

    function showIdle() {
      if (podiumShown || ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('snow')}</div>
        <div class="sti-name">눈싸움</div>
        <div class="sti-desc">관객은 /play에서 [❄️ 눈뭉치 던지기]로 상대 눈사람을 공격! HP가 0이면 OUT</div>
        <div class="sti-hint">▶ 시작을 누르면 눈싸움이 시작됩니다</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function showPodium(results) {
      if (podiumShown) return;
      podiumShown = true; hideIdle();
      const top = results.slice(0, 3).map((r) => ({
        rank: r.rank, name: r.name, color: r.color,
        detail: r.alive ? `🏆 생존 · HP ${r.hp}` : `HP 0 · ${r.hitDealt} 데미지`
      }));
      ui.innerHTML = U.podiumHtml({
        title: '눈싸움 결과',
        subtitle: `${state.settings.teamMode ? '단체전' : '개인전'} · 최후의 눈사람은?`,
        top, fullLabel: '전체 순위 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = () => {
        const medal = (r) => String(r);
        const rows = results.map((r) => `<tr class="${r.rank <= 3 ? 'top' : ''}"><td class="r-rank">${medal(r.rank)}</td><td><span class="r-color" style="background:${U.escapeHtml(r.color)}"></span>${U.escapeHtml(r.name)}${r.isSim ? ' <span class="tag-sim">연습</span>' : ''}${r.isTeam ? ' <small>(팀)</small>' : ''}${r.isBot ? ' <small>(AI)</small>' : ''}</td><td>${r.alive ? '생존' : (r.koAt != null ? (r.koAt / 1000).toFixed(1) + '초에 OUT' : 'OUT')}</td><td class="r-num">HP ${r.hp}</td><td class="r-num">${r.thrown}회 · ${r.hitDealt} 피해</td></tr>`).join('');
        host.showRankModal('눈싸움 전체 순위', `<table class="rank-table"><thead><tr><th>순위</th><th>눈사람</th><th>결과</th><th style="text-align:right">체력</th><th style="text-align:right">전적</th></tr></thead><tbody>${rows}</tbody></table>`);
      };
      confetti = [];
      for (let i = 0; i < 160; i++) confetti.push({ x: Math.random() * W, y: -30 - Math.random() * H * 0.6, vx: (Math.random() - .5) * 80, vy: 120 + Math.random() * 180, rot: Math.random() * 6, vr: (Math.random() - .5) * 8, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8, color: i % 2 ? '#ffffff' : Q.PALETTE[i % Q.PALETTE.length] });
      Q.sfx.win();
    }
    function hidePodium() {
      if (!podiumShown) return;
      podiumShown = false;
      const p = ui.querySelector('[data-podium]');
      if (p) p.remove();
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'snow') return;
      const sig = (g.entities || []).map((e) => e.id).join(',');
      if (sig !== order.map((e) => e.id).join(',')) {
        order = (g.entities || []).map((e) => ({ ...e }));
        live = new Map();
        order.forEach((e) => live.set(e.id, { hp: 100, alive: true, flash: 0, shake: 0, throwT: 0 }));
        aliveCount = order.length;
        refreshShown(true);
      } else {
        order = (g.entities || []).map((e) => ({ ...e }));
        refreshShown(false);
      }
      elapsed = g.elapsed || 0; maxTime = g.maxTime || 80000; status = g.status;
      if (g.aliveCount != null) aliveCount = g.aliveCount;
      if (g.status === 'ready') {
        live.forEach((l) => { l.hp = 100; l.alive = true; l.flash = 0; l.shake = 0; });
        aliveCount = order.length;
        projectiles = []; particles = []; floaters = []; confetti = [];
      }
      if (s.phase === 'finished' && g.results) {
        resultsShown = g.results;
        showPodium(g.results);
        // force final hp/alive
        if (g.results) g.results.forEach((r) => { const l = live.get(r.id); if (l) { l.hp = r.hp; l.alive = r.alive; } });
      } else hidePodium();
      if (s.phase !== 'lobby') hideIdle();
      if (s.phase === 'lobby' && g.status === 'ready') showIdle();
    }

    function onTick(f) {
      if (!f || f.t !== 'snow') return;
      elapsed = f.elapsed; status = f.status;
      if (Array.isArray(f.entities)) {
        for (const row of f.entities) {
          const [id, hp, alive] = row;
          const l = live.get(id);
          if (l && status !== 'finished') { l.hp = hp; l.alive = !!alive; }
        }
      }
      if (f.aliveCount != null) aliveCount = f.aliveCount;
      else if (Array.isArray(f.entities)) aliveCount = f.entities.filter((r) => r[2] === 1).length;
      // 캐시된 상위 3명 (매 프레임 정렬 제거)
      if (Array.isArray(f.entities)) {
        topList = order.map((e) => ({ e, l: live.get(e.id) })).filter((x) => x.l)
          .sort((a, b) => (b.l.alive - a.l.alive) || (b.l.hp - a.l.hp)).slice(0, 3);
        refreshShown(false);
      }
    }

    function onEvent(name, data) {
      if (name === 'snow:hit' && data) {
        const fromP = layout.get(data.from), toP = layout.get(data.to);
        if (fromP && toP) {
          projectiles.push({ fromId: data.from, toId: data.to, x0: fromP.x, y0: fromP.y - 150 * fromP.s, x1: toP.x, y1: toP.y - 120 * toP.s, t: 0, dur: 0.32, dmg: data.dmg, ko: data.ko, done: false });
        }
        const fl = live.get(data.from); if (fl) fl.throwT = 0.3;
        Q.sfx.tap();
      }
      if (name === 'snow:finish') Q.sfx.win();
    }

    function applyHit(p) {
      const l = live.get(p.toId);
      const toP = layout.get(p.toId);
      if (l) { l.hp = Math.max(0, l.hp); l.flash = 1; l.shake = 0.35; if (p.ko) l.alive = false; }
      if (toP) {
        // snow splat particles
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * Math.PI * 2, sp = 90 + Math.random() * 260;
          particles.push({ x: toP.x, y: toP.y - 130 * toP.s, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0, max: 0.5 + Math.random() * 0.4, size: 4 + Math.random() * 5, color: i % 3 === 0 ? '#bae6fd' : '#ffffff' });
        }
        floaters.push({ x: toP.x, y: toP.y - 190 * toP.s, text: `-${p.dmg}`, color: '#fca5a5', life: 0, max: 0.9, size: 32 });
        if (p.ko) floaters.push({ x: toP.x, y: toP.y - 240 * toP.s, text: 'OUT! 💀', color: '#fde047', life: 0, max: 1.4, size: 40 });
      }
      Q.sfx.pop();
    }

    /* ── drawing ── */
    function drawWinter(t) {
      const sky = ctx.createLinearGradient(0, 0, 0, 520);
      sky.addColorStop(0, '#05070D'); sky.addColorStop(0.55, '#101A3A'); sky.addColorStop(1, '#1F1B4B');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 520);
      // moon
      ctx.fillStyle = 'rgba(0,240,255,.16)'; ctx.beginPath(); ctx.arc(1380, 110, 96, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,240,255,.25)'; ctx.beginPath(); ctx.arc(1380, 110, 70, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#E8FAFF'; ctx.beginPath(); ctx.arc(1380, 110, 52, 0, Math.PI * 2); ctx.fill();
      // distant mountains
      ctx.fillStyle = '#141E40';
      ctx.beginPath(); ctx.moveTo(0, 470); ctx.lineTo(220, 300); ctx.lineTo(420, 430); ctx.lineTo(640, 280); ctx.lineTo(900, 450); ctx.lineTo(1150, 320); ctx.lineTo(1420, 460); ctx.lineTo(1600, 380); ctx.lineTo(1600, 520); ctx.lineTo(0, 520); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3A4C8C';
      ctx.beginPath(); ctx.moveTo(220, 300); ctx.lineTo(280, 344); ctx.lineTo(240, 350); ctx.lineTo(200, 340); ctx.lineTo(160, 352); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(640, 280); ctx.lineTo(710, 328); ctx.lineTo(660, 334); ctx.lineTo(620, 320); ctx.lineTo(580, 336); ctx.closePath(); ctx.fill();
      // pine trees
      const pines = [[90, 520, 1.1], [300, 560, 0.85], [1300, 540, 0.95], [1510, 560, 1.15], [700, 520, 0.7]];
      pines.forEach(([x, y, s]) => drawPine(x, y, s));
      // snow ground
      const snow = ctx.createLinearGradient(0, 470, 0, H);
      snow.addColorStop(0, '#1B2A55'); snow.addColorStop(0.5, '#111E42'); snow.addColorStop(1, '#0A1430');
      ctx.fillStyle = snow;
      ctx.beginPath(); ctx.moveTo(0, 500);
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 480 + Math.sin(x * 0.007 + 0.6) * 26 + Math.sin(x * 0.02) * 8);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // snow drifts highlights
      ctx.fillStyle = 'rgba(0,240,255,.08)';
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(180 + i * 420, 760 + (i % 2) * 70, 240, 40, 0, 0, Math.PI * 2); ctx.fill(); }
      // snow forts (decor)
      drawFort(70, 700, 1); drawFort(1420, 700, -1);

      // snowflakes
      for (const f of flakes) {
        f.y += f.vy * 0.016 * 60 * 0.016 + f.vy * 0.002;
        f.x += Math.sin(t * 1.5 + f.phase) * 0.4 + f.drift * 0.016;
        if (f.y > H + 10) { f.y = -10; f.x = Math.random() * W; }
        if (f.x < -10) f.x = W + 10; if (f.x > W + 10) f.x = -10;
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    function drawPine(x, y, s) {
      ctx.fillStyle = '#1B2748'; ctx.fillRect(x - 8 * s, y - 20 * s, 16 * s, 50 * s);
      for (let k = 0; k < 3; k++) {
        const w = (70 - k * 16) * s, h = 56 * s, ty = y - 14 * s - k * 42 * s;
        ctx.fillStyle = k % 2 ? '#0E2A36' : '#113442';
        ctx.beginPath(); ctx.moveTo(x, ty - h); ctx.lineTo(x + w / 2, ty); ctx.lineTo(x - w / 2, ty); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#7DF3FF';
        ctx.beginPath(); ctx.moveTo(x, ty - h); ctx.lineTo(x + w * 0.24, ty - h * 0.45); ctx.lineTo(x, ty - h * 0.55); ctx.lineTo(x - w * 0.24, ty - h * 0.45); ctx.closePath(); ctx.fill();
      }
    }

    function drawFort(x, y, dir) {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4 - (r === 2 ? 1 : 0); c++) {
          const bx = x + dir * (c * 62 + (r % 2) * 30);
          const by = y - r * 34;
          ctx.fillStyle = r % 2 ? '#1A2A55' : '#22356A';
          U.roundRect(ctx, bx, by, 58, 32, 8); ctx.fill();
          ctx.strokeStyle = 'rgba(0,240,255,.45)'; ctx.lineWidth = 2; U.roundRect(ctx, bx, by, 58, 32, 8); ctx.stroke();
        }
      }
    }

    function drawSnowman(e, l, t) {
      const P = layout.get(e.id); if (!P) return;
      const s = P.s;
      const x = P.x + (l.shake > 0 ? (Math.random() - 0.5) * 14 : 0);
      const y = P.y + (l.shake > 0 ? (Math.random() - 0.5) * 8 : 0);

      // shadow
      ctx.fillStyle = 'rgba(30,64,175,.18)';
      ctx.beginPath(); ctx.ellipse(x, y, 50 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();

      if (!l.alive) {
        // collapsed snow pile
        ctx.fillStyle = '#f1f5f9';
        ctx.beginPath(); ctx.ellipse(x, y - 8 * s, 52 * s, 20 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.beginPath(); ctx.arc(x - 16 * s, y - 16 * s, 8 * s, 0, Math.PI * 2); ctx.arc(x + 14 * s, y - 12 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
        // hat lying
        ctx.fillStyle = U.shade(e.color, -0.2); U.roundRect(ctx, x + 22 * s, y - 30 * s, 30 * s, 10 * s, 4); ctx.fill();
        ctx.fillStyle = '#64748b'; ctx.font = `900 ${Math.max(14, 20 * s)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('💀 OUT', x, y - 58 * s);
        ctx.font = `800 ${Math.max(12, 17 * s)}px sans-serif`; ctx.fillStyle = 'rgba(51,65,85,.8)';
        ctx.fillText(U.truncate(e.name, 8), x, y - 84 * s);
        return;
      }

      const dir = P.dir;
      const wind = l.throwT > 0 ? Math.sin(l.throwT * 20) : 0;
      ctx.save();
      ctx.translate(x, y); ctx.scale(dir * s, s);
      // body
      const bodyGrad = ctx.createRadialGradient(-10, -60, 8, 0, -50, 60);
      bodyGrad.addColorStop(0, '#ffffff'); bodyGrad.addColorStop(1, '#dbeafe');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath(); ctx.arc(0, -42, 44, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -96, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -138, 24, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // buttons
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(0, -104, 3.4, 0, Math.PI * 2); ctx.arc(0, -88, 3.4, 0, Math.PI * 2); ctx.arc(0, -50, 3.6, 0, Math.PI * 2); ctx.arc(0, -32, 3.6, 0, Math.PI * 2); ctx.fill();
      // scarf
      ctx.fillStyle = e.color;
      U.roundRect(ctx, -26, -122, 52, 12, 5); ctx.fill();
      U.roundRect(ctx, 12, -116, 12, 34, 4); ctx.fill();
      // arms (stick) – throwing arm animates
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-30, -92); ctx.lineTo(-58, -118 - wind * 26); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(30, -92); ctx.lineTo(58, -118 + wind * 30); ctx.stroke();
      ctx.lineCap = 'butt';
      // hat
      ctx.fillStyle = U.shade(e.color, -0.3);
      U.roundRect(ctx, -26, -168, 52, 10, 5); ctx.fill();
      U.roundRect(ctx, -17, -194, 34, 30, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; U.roundRect(ctx, -17, -180, 34, 7, 2); ctx.fill();
      // eyes
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(-8, -144, 3.6, 0, Math.PI * 2); ctx.arc(7, -144, 3.6, 0, Math.PI * 2); ctx.fill();
      // carrot nose
      ctx.fillStyle = '#f97316';
      ctx.beginPath(); ctx.moveTo(2, -136); ctx.lineTo(24, -131); ctx.lineTo(2, -127); ctx.closePath(); ctx.fill();
      // smile
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, -128, 9, 0.25, Math.PI - 0.25); ctx.stroke();
      ctx.restore();

      // hit flash
      if (l.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${l.flash * 0.65})`;
        ctx.beginPath(); ctx.arc(x, y - 92 * s, 74 * s, 0, Math.PI * 2); ctx.fill();
      }

      // HP bar + name
      const bw = Math.max(72, 96 * s), bh = Math.max(9, 13 * s);
      const bx = x - bw / 2, by = y - 206 * s;
      ctx.fillStyle = 'rgba(15,23,42,.72)'; U.roundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 6); ctx.fill();
      const frac = U.clamp(l.hp / 100, 0, 1);
      ctx.fillStyle = frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : '#ef4444';
      U.roundRect(ctx, bx, by, bw * frac, bh, 4); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `900 ${Math.round(bh + 2)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(l.hp)), x, by + bh / 2 + 1);

      const label = U.truncate(e.name, 8);
      ctx.font = `900 ${Math.max(13, 17 * s)}px sans-serif`;
      const tw = ctx.measureText(label).width;
      const ly = by - 22;
      ctx.fillStyle = 'rgba(8,15,35,.72)';
      U.roundRect(ctx, x - tw / 2 - 20, ly - 13, tw + 32, 26, 13); ctx.fill();
      ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(x - tw / 2 - 6, ly, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
      ctx.fillText(label, x - tw / 2 + 2, ly + 1);
    }

    function drawProjectiles() {
      for (const p of projectiles) {
        if (p.done) continue;
        const k = U.clamp(p.t / p.dur, 0, 1);
        const x = U.lerp(p.x0, p.x1, k);
        const y = U.lerp(p.y0, p.y1, k) - Math.sin(k * Math.PI) * 90;
        // trail
        for (let j = 0; j < 4; j++) {
          const kk = Math.max(0, k - j * 0.06);
          const tx = U.lerp(p.x0, p.x1, kk), ty = U.lerp(p.y0, p.y1, kk) - Math.sin(kk * Math.PI) * 90;
          ctx.fillStyle = `rgba(255,255,255,${0.5 - j * 0.11})`;
          ctx.beginPath(); ctx.arc(tx, ty, 10 - j * 2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 2; ctx.stroke();
      }
    }

    function drawHud(t) {
      ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, 24, 20, 250, 52, 26); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('❄️ 눈싸움', 46, 47);

      if (status === 'playing' || status === 'ending' || status === 'finished') {
        const alive = aliveCount;
        const left = Math.max(0, maxTime - elapsed);
        ctx.fillStyle = 'rgba(8,15,35,.75)'; U.roundRect(ctx, W / 2 - 220, 16, 440, 52, 26); ctx.fill();
        ctx.fillStyle = '#bae6fd'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`⏱ ${(elapsed / 1000).toFixed(0)}초 / ${Math.round(maxTime / 1000)}초 · 생존 ${alive}명`, W / 2, 43);

        // top 3 by hp (캐시 사용)
        const top = topList;
        const lw = 300, lx = W - lw - 20;
        ctx.fillStyle = 'rgba(8,15,35,.68)'; U.roundRect(ctx, lx, 16, lw, 44 + top.length * 30, 14); ctx.fill();
        ctx.fillStyle = '#cbd5e1'; ctx.font = '900 16px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('💪 생존 순위', lx + 16, 38);
        top.forEach((x, i) => {
          const yy = 66 + i * 30;
          ctx.fillStyle = '#fff'; ctx.font = '800 18px sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(`${i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'} ${U.truncate(x.e.name, 9)}`, lx + 16, yy);
          ctx.textAlign = 'right'; ctx.fillStyle = x.l.alive ? '#86efac' : '#94a3b8';
          ctx.fillText(x.l.alive ? `HP ${Math.round(x.l.hp)}` : 'OUT', lx + lw - 16, yy);
        });
        if (order.length > MAX_SHOW) {
          ctx.textAlign = 'left'; ctx.fillStyle = '#cbd5e1'; ctx.font = '800 14px sans-serif';
          ctx.fillText(`총 ${order.length}명 중 상위 ${MAX_SHOW}명 표시`, lx + 16, 58 + top.length * 30);
        }
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      // update entity fx
      for (const l of live.values()) {
        l.flash = Math.max(0, l.flash - dt * 3.2);
        l.shake = Math.max(0, l.shake - dt * 1.8);
        l.throwT = Math.max(0, l.throwT - dt);
      }
      // projectiles
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.t += dt;
        if (!p.done && p.t >= p.dur) { p.done = true; applyHit(p); }
        if (p.t > p.dur + 0.05) projectiles.splice(i, 1);
      }
      // particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const q = particles[i]; q.life += dt;
        if (q.life >= q.max) { particles.splice(i, 1); continue; }
        q.vy += 260 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      }
      // floaters
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i]; f.life += dt;
        if (f.life >= f.max) { floaters.splice(i, 1); continue; }
        f.y -= 50 * dt;
      }

      drawWinter(time);

      // 1,000명일 때는 상위 MAX_SHOW명만 그림
      for (const e of shown) {
        const l = live.get(e.id);
        if (l) drawSnowman(e, l, time);
      }
      drawProjectiles();

      // particles
      for (const q of particles) {
        const a = 1 - q.life / q.max;
        ctx.globalAlpha = a; ctx.fillStyle = q.color;
        ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (0.5 + a * 0.6), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // floaters
      for (const f of floaters) {
        const k = f.life / f.max;
        ctx.save(); ctx.globalAlpha = 1 - k * k;
        ctx.font = `900 ${f.size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,15,35,.85)'; ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      if (status !== 'ready') drawHud(time);

      for (const c of confetti) {
        c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
        if (c.y > H + 20) { c.y = -20; c.x = Math.random() * W; }
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
        ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore();
      }
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick: onTick,
      event: onEvent,
      destroy() { cancelAnimationFrame(raf); sc.destroy(); ui.remove(); }
    };
  };
})();
