/* 🏇 경품 달리기 추첨 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.racing = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let anim = null;   // {t, lanes:[{label,isWinner,finishAt,phase,color}], winners, round, maxFinish, ended}
    let confetti = [];
    let raf = null, lastTs = 0, time = 0;
    let bannerKey = '';

    const TRACK_TOP = 250, TRACK_BOT = 862, START_X = 150, FINISH_X = 1424;
    const GAME_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899', '#06b6d4', '#84cc16'];

    function buildLanes(lanes, round) {
      const list = (lanes || []).map((l, i) => ({
        label: String(l.label), isWinner: !!l.isWinner,
        finishAt: l.finishAt || 5, phase: (i * 1.7) % 6.28,
        color: GAME_COLORS[i % GAME_COLORS.length]
      }));
      return {
        t: 0, lanes: list, winners: list.filter((l) => l.isWinner).map((l) => l.label),
        round: round || 1, maxFinish: Math.max(4.2, ...list.map((l) => l.finishAt)), ended: false
      };
    }

    function showIdle() {
      if (anim) return;
      if (ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('racing')}</div>
        <div class="sti-name">경품 달리기 추첨</div>
        <div class="sti-desc">후보들이 트랙을 질주! 가장 먼저 결승선을 끊는 사람이 경품 당첨!</div>
        <div class="sti-hint">▶ 시작을 누르면 달리기가 시작됩니다</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'racing') return;
      if (s.phase === 'lobby' || (g.status === 'ready' && s.phase !== 'playing')) {
        anim = null; bannerKey = ''; ui.innerHTML = ''; confetti = [];
        showIdle();
        return;
      }
      hideIdle();
      if (g.status === 'finished' && g.results && Array.isArray(g.results.lanes) && g.results.lanes.length) {
        const key = 'fin-' + g.round;
        if (!anim || anim.round !== g.round) {
          anim = buildLanes(g.results.lanes, g.round);
          anim.t = 999; anim.ended = true;
          showBanner(anim);
        }
      } else if (g.status === 'ready' && s.phase === 'playing') {
        anim = null; bannerKey = '';
      }
    }

    function onEvent(name, data) {
      if (name === 'race:start' && data) {
        anim = buildLanes(data.lanes, data.round);
        bannerKey = '';
        ui.innerHTML = '';
        Q.sfx.whoosh();
        setTimeout(() => Q.sfx.tick(), 200);
      }
      if (name === 'race:finish' && anim) {
        anim.ended = true;
      }
    }

    function showBanner(a) {
      const key = 'b' + a.round;
      if (bannerKey === key) return;
      bannerKey = key;
      const items = (a.winners || []).map((w) => `<div class="rb-item">🎁 ${U.escapeHtml(w)}</div>`).join('');
      ui.innerHTML = `<div class="race-banner"><div class="rb-title">🎉 경품 당첨!</div><div class="rb-list">${items}</div></div>`;
      confetti = [];
      for (let i = 0; i < 200; i++) confetti.push({ x: Math.random() * W, y: -20 - Math.random() * 500, vx: (Math.random() - .5) * 100, vy: 150 + Math.random() * 220, rot: Math.random() * 6, vr: (Math.random() - .5) * 9, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8, color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)] });
      Q.sfx.win();
    }

    /* ── drawing ── */
    function drawStadium(t) {
      // evening sky / stadium backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, TRACK_TOP + 30);
      bg.addColorStop(0, '#05070D'); bg.addColorStop(0.6, '#0B1030'); bg.addColorStop(1, '#1B1046');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, TRACK_TOP + 30);
      // floodlights
      for (let i = 0; i < 6; i++) {
        const lx = 130 + i * 270, ly = 26;
        ctx.fillStyle = '#7DF3FF'; U.roundRect(ctx, lx - 34, ly - 10, 68, 18, 6); ctx.fill();
        const beam = ctx.createLinearGradient(lx, ly, lx, TRACK_TOP + 140);
        beam.addColorStop(0, 'rgba(0,240,255,.18)'); beam.addColorStop(1, 'rgba(0,240,255,0)');
        ctx.fillStyle = beam;
        ctx.beginPath(); ctx.moveTo(lx - 30, ly + 8); ctx.lineTo(lx + 30, ly + 8); ctx.lineTo(lx + 150, TRACK_TOP + 140); ctx.lineTo(lx - 150, TRACK_TOP + 140); ctx.closePath(); ctx.fill();
      }
      // grandstand
      ctx.fillStyle = '#0A0F1E';
      ctx.beginPath(); ctx.moveTo(0, TRACK_TOP - 20); ctx.lineTo(0, 150); ctx.lineTo(W, 120); ctx.lineTo(W, TRACK_TOP - 20); ctx.closePath(); ctx.fill();
      // crowd dots
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 46; c++) {
          const cxp = 20 + c * 35 + (r % 2) * 16, cyp = 164 + r * 20 + (c % 3) * 2;
          const bob = Math.sin(t * 5 + c * 0.7 + r) * 3;
          ctx.fillStyle = Q.PALETTE[(c * 7 + r * 5) % Q.PALETTE.length];
          ctx.globalAlpha = 0.75;
          ctx.beginPath(); ctx.arc(cxp, cyp + bob, 7, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // rail
      ctx.fillStyle = 'rgba(0,240,255,.75)'; ctx.fillRect(0, TRACK_TOP - 24, W, 8);
      // track
      const tr = ctx.createLinearGradient(0, TRACK_TOP, 0, TRACK_BOT);
      tr.addColorStop(0, '#1C1148'); tr.addColorStop(0.5, '#120B30'); tr.addColorStop(1, '#0A0818');
      ctx.fillStyle = tr; ctx.fillRect(0, TRACK_TOP, W, TRACK_BOT - TRACK_TOP);
      // bottom apron
      ctx.fillStyle = '#070C18'; ctx.fillRect(0, TRACK_BOT, W, H - TRACK_BOT + 20);
    }

    function drawTrackMarks(t) {
      const n = Math.max(1, anim ? anim.lanes.length : 8);
      const laneH = (TRACK_BOT - TRACK_TOP) / n;
      ctx.strokeStyle = 'rgba(0,240,255,.35)'; ctx.lineWidth = 3;
      for (let i = 0; i <= n; i++) {
        const y = TRACK_TOP + i * laneH;
        ctx.beginPath(); ctx.moveTo(START_X - 60, y); ctx.lineTo(FINISH_X + 80, y); ctx.stroke();
      }
      // distance ticks
      for (let m = 0; m <= 5; m++) {
        const x = U.lerp(START_X, FINISH_X, m / 5);
        ctx.fillStyle = 'rgba(255,255,255,.25)';
        ctx.font = '700 16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        if (m > 0 && m < 5) ctx.fillText(m * 20 + 'm', x, TRACK_BOT + 8);
      }
      // start posts
      ctx.fillStyle = '#00F0FF'; ctx.fillRect(START_X - 6, TRACK_TOP - 4, 6, TRACK_BOT - TRACK_TOP + 8);
      // finish line checkered
      const cell = Math.max(8, Math.min(16, laneH / 4));
      for (let y = TRACK_TOP; y < TRACK_BOT; y += cell) {
        for (let c = 0; c < 2; c++) {
          ctx.fillStyle = ((Math.round((y - TRACK_TOP) / cell) + c) % 2 === 0) ? '#0f172a' : '#ffffff';
          ctx.fillRect(FINISH_X + c * cell, y, cell, Math.min(cell, TRACK_BOT - y));
        }
      }
      // finish posts + banner
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(FINISH_X - 4, TRACK_TOP - 62, 8, TRACK_BOT - TRACK_TOP + 62);
      ctx.fillRect(FINISH_X + 30, TRACK_TOP - 62, 8, TRACK_BOT - TRACK_TOP + 62);
      ctx.fillStyle = '#0E1424'; U.roundRect(ctx, FINISH_X - 96, TRACK_TOP - 92, 232, 44, 10); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; U.roundRect(ctx, FINISH_X - 96, TRACK_TOP - 92, 232, 44, 10); ctx.stroke();
      ctx.fillStyle = '#00F0FF'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🏁 FINISH', FINISH_X + 20, TRACK_TOP - 69);
      // ribbon (breaks once winners finish)
      const broken = anim && anim.lanes.some((l) => l.isWinner && anim.t >= l.finishAt);
      if (!broken) {
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(FINISH_X + 8, TRACK_TOP + laneH * 0.2); ctx.quadraticCurveTo(FINISH_X + 24, (TRACK_TOP + TRACK_BOT) / 2, FINISH_X + 8, TRACK_BOT - laneH * 0.2); ctx.stroke();
      } else {
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(FINISH_X + 8, TRACK_TOP + laneH * 0.2); ctx.quadraticCurveTo(FINISH_X + 60, TRACK_TOP + laneH * 0.7, FINISH_X + 40, (TRACK_TOP + TRACK_BOT) / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(FINISH_X + 8, TRACK_BOT - laneH * 0.2); ctx.quadraticCurveTo(FINISH_X + 62, TRACK_BOT - laneH * 0.7, FINISH_X + 42, (TRACK_TOP + TRACK_BOT) / 2); ctx.stroke();
      }
    }

    function runnerProgress(l, t) {
      const raw = t / l.finishAt;
      let p = Math.pow(U.clamp(raw, 0, 1), 1.42);
      // wobble / stumble
      const wob = Math.sin(t * 5.2 + l.phase) * 0.035 * (1 - p * 0.6);
      return U.clamp(p + wob * (p > 0.02 && p < 0.99 ? 1 : 0), 0, 1);
    }

    function drawRunner(l, i, laneH, t) {
      const p = runnerProgress(l, t);
      const y = TRACK_TOP + i * laneH + laneH * 0.56;
      const x = START_X + (FINISH_X - START_X) * p;
      const s = U.clamp(laneH / 84, 0.55, 1.25);
      const running = p < 0.999 && p > 0.001;
      const step = running ? Math.sin(t * 16 + l.phase) : 0;
      const finished = p >= 0.999;
      const bob = running ? Math.abs(Math.sin(t * 16 + l.phase)) * 6 * s : (finished ? Math.sin(t * 3 + l.phase) * 2 : 0);

      ctx.save();
      ctx.translate(x, y - bob);

      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.ellipse(0, bob + 4 * s, 30 * s, 8 * s, 0, 0, Math.PI * 2); ctx.fill();

      // speed lines
      if (running && p > 0.15) {
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3 * s;
        for (let k = 0; k < 3; k++) {
          const ly = (-18 + k * 16) * s;
          ctx.beginPath(); ctx.moveTo(-46 * s, ly); ctx.lineTo(-70 * s - Math.abs(step) * 10 * s - k * 6 * s, ly); ctx.stroke();
        }
      }

      // legs
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 5.5 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6 * s, 6 * s); ctx.lineTo(-6 * s + step * 16 * s, 26 * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6 * s, 6 * s); ctx.lineTo(6 * s - step * 16 * s, 26 * s); ctx.stroke();
      ctx.lineCap = 'butt';

      // far arm
      ctx.strokeStyle = U.shade(l.color, -0.2); ctx.lineWidth = 4.5 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(4 * s, -14 * s); ctx.lineTo(4 * s - step * 16 * s, 2 * s); ctx.stroke();
      // body
      const bodyG = ctx.createLinearGradient(0, -26 * s, 0, 12 * s);
      bodyG.addColorStop(0, U.shade(l.color, 0.3)); bodyG.addColorStop(1, l.color);
      ctx.fillStyle = bodyG;
      U.roundRect(ctx, -15 * s, -26 * s, 30 * s, 36 * s, 12 * s); ctx.fill();
      ctx.strokeStyle = U.shade(l.color, -0.35); ctx.lineWidth = 2.2 * s; U.roundRect(ctx, -15 * s, -26 * s, 30 * s, 36 * s, 12 * s); ctx.stroke();
      // near arm
      ctx.strokeStyle = l.color; ctx.lineWidth = 4.5 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-4 * s, -14 * s); ctx.lineTo(-4 * s + step * 16 * s, 2 * s); ctx.stroke();
      ctx.lineCap = 'butt';
      // head
      ctx.fillStyle = '#fcd9b6'; ctx.beginPath(); ctx.arc(0, -36 * s, 11 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.arc(0, -39 * s, 11 * s, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.arc(-4 * s, -36 * s, 1.8 * s, 0, Math.PI * 2); ctx.arc(4 * s, -36 * s, 1.8 * s, 0, Math.PI * 2); ctx.fill();
      // bib
      ctx.fillStyle = '#ffffff'; U.roundRect(ctx, -13 * s, -22 * s, 26 * s, 20 * s, 5 * s); ctx.fill();
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5 * s; U.roundRect(ctx, -13 * s, -22 * s, 26 * s, 20 * s, 5 * s); ctx.stroke();
      ctx.fillStyle = '#0f172a'; ctx.font = `900 ${(l.label.length > 3 ? 9 : 13) * s}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(U.truncate(l.label, 4), 0, -11.5 * s);
      ctx.restore();

      // name pill above runner
      ctx.save();
      const label = U.truncate(l.label, 8);
      ctx.font = `900 ${Math.max(14, 19 * s)}px sans-serif`;
      const tw = ctx.measureText(label).width;
      const lx = x, ly = y - 62 * s - bob;
      ctx.fillStyle = 'rgba(8,15,35,.78)';
      U.roundRect(ctx, lx - tw / 2 - 12, ly - 15, tw + 24, 30, 15); ctx.fill();
      ctx.fillStyle = l.color; ctx.beginPath(); ctx.arc(lx - tw / 2, ly, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, lx + 3, ly + 1);
      ctx.restore();

      // lane number at left
      ctx.fillStyle = 'rgba(8,15,35,.55)'; ctx.beginPath(); ctx.arc(START_X - 34, y - 8 * s, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), START_X - 34, y - 7 * s);
    }

    function drawHud(t) {
      if (!anim) return;
      ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, 24, 20, 360, 52, 26); ctx.fill();
      ctx.strokeStyle = 'rgba(250,204,21,.6)'; ctx.lineWidth = 2; U.roundRect(ctx, 24, 20, 360, 52, 26); ctx.stroke();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(`🏇 경품 달리기 · ${anim.round}회차`, 46, 47);

      if (g) {
        ctx.fillStyle = 'rgba(8,15,35,.65)'; U.roundRect(ctx, W - 370, 20, 346, 44, 22); ctx.fill();
        ctx.fillStyle = '#cbd5e1'; ctx.font = '800 19px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`후보 ${g.poolSize}명 · 남음 ${g.remaining}명 · 당첨 ${anim.winners.length}명`, W - 197, 43);
      }
      // countdown text while running
      if (!anim.ended && anim.t < anim.maxFinish - 0.4) {
        const left = Math.max(0, Math.ceil(anim.maxFinish - anim.t));
        ctx.fillStyle = 'rgba(8,15,35,.7)'; U.roundRect(ctx, W / 2 - 60, 84, 120, 46, 23); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`🏁 ${left}`, W / 2, 108);
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      if (anim && !anim.ended) {
        anim.t += dt;
        // footsteps tick
        if (anim.t < anim.maxFinish + 0.4) {
          const beat = Math.floor(anim.t * 7);
          if (beat !== anim._beat) { anim._beat = beat; if (Math.random() < 0.5) Q.sfx.tap(); }
        }
        if (anim.t >= anim.maxFinish + 0.35) {
          anim.ended = true;
          showBanner(anim);
        }
      }

      drawStadium(time);
      drawTrackMarks(time);
      if (anim) {
        const n = Math.max(1, anim.lanes.length);
        const laneH = (TRACK_BOT - TRACK_TOP) / n;
        for (let i = 0; i < anim.lanes.length; i++) drawRunner(anim.lanes[i], i, laneH, anim.t);
        drawHud(time);
      }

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
      tick() {},
      event: onEvent,
      destroy() { cancelAnimationFrame(raf); sc.destroy(); ui.remove(); }
    };
  };
})();
