/* 🐶 강아지 부르기 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.dog = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let topCallers = [];      // [{nickname, calls, color}]
    let totalCalls = 0;
    let endsAt = null, windowMs = 6000;
    let bubbles = [], hearts = [], confetti = [];
    let anim = null;          // {phase:'run'|'celebrate', t, winner, fromX, toX}
    let barkT = 0, bubbleT = 0, heartT = 0;
    let raf = null, lastTs = 0, time = 0;

    const DOG_HOME_X = 330, GROUND_Y = 706;
    const TARGET_X = 1190, TARGET_Y = 724;

    function showIdle() {
      if (ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle" style="justify-content:flex-start;padding-top:8%">
        <div class="sti-emoji">${Q.gameIcon('dog')}</div>
        <div class="sti-name">강아지 부르기</div>
        <div class="sti-desc">관객은 /play에서 [🐶 이리와!]를 연타! 가장 많이 부른 사람에게 강아지가 달려갑니다</div>
        <div class="sti-hint">▶ 시작을 누르면 강아지가 귀를 기울입니다</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function resetRound() {
      anim = null; bubbles = []; hearts = []; confetti = [];
      topCallers = []; totalCalls = 0;
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'dog') return;
      windowMs = g.windowMs || 6000;
      endsAt = g.endsAt || null;
      totalCalls = g.callTotal || 0;
      topCallers = g.top || [];
      if (s.phase === 'lobby' || g.status === 'ready') {
        resetRound(); hideIdle(); showIdle();
        return;
      }
      hideIdle();
      if (g.status === 'calling') {
        if (!anim) { /* keep */ } else if (anim.phase === 'celebrate' || anim.phase === 'run') { /* stale */ }
        if (anim && anim.round !== g.round) resetRound();
      }
      if (g.status === 'finished' && g.winner) {
        if (!anim || anim.round !== g.round) {
          anim = { phase: 'celebrate', t: 0, round: g.round, winner: g.winner, fromX: DOG_HOME_X, toX: TARGET_X };
          if (!anim._started) { anim._started = true; burstHearts(TARGET_X, TARGET_Y - 120, 26); Q.sfx.win(); }
        }
      }
      if (g.round && g.round !== (g._lastRound)) g._lastRound = g.round;
    }

    function onEvent(name, data) {
      if (name === 'dog:start' && data) {
        resetRound();
        windowMs = data.windowMs; endsAt = data.endsAt;
        Q.sfx.whoosh();
      }
      if (name === 'dog:winner' && data) {
        const w = data.winner;
        endsAt = null;
        const toX = w ? TARGET_X : 900;
        anim = { phase: 'run', t: 0, round: data.round || (g ? g.round : 1), winner: w, fromX: DOG_HOME_X, toX, _started: true };
        Q.sfx.popper && Q.sfx.popper();
      }
    }

    function burstHearts(x, y, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 260;
        hearts.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
          size: 16 + Math.random() * 22, life: 0, max: 1.2 + Math.random() * 0.9,
          color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)]
        });
      }
    }

    function onTick(f) {
      if (!f || f.t !== 'dog') return;
      if (f.endsAt) endsAt = f.endsAt;
      if (f.total != null) totalCalls = f.total;
      if (Array.isArray(f.top)) topCallers = f.top;
    }

    /* ── drawing ── */
    function drawPark(t) {
      const sky = ctx.createLinearGradient(0, 0, 0, 470);
      sky.addColorStop(0, '#05070D'); sky.addColorStop(0.6, '#0B1030'); sky.addColorStop(1, '#1B1046');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 470);
      // sun
      const sx = 1400, sy = 100;
      const glow = ctx.createRadialGradient(sx, sy, 16, sx, sy, 170);
      glow.addColorStop(0, 'rgba(0,240,255,.55)'); glow.addColorStop(0.4, 'rgba(139,92,246,.32)'); glow.addColorStop(1, 'rgba(139,92,246,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sx, sy, 170, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7DF3FF'; ctx.beginPath(); ctx.arc(sx, sy, 46, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(t * 0.2);
      ctx.strokeStyle = 'rgba(0,240,255,.4)'; ctx.lineWidth = 5;
      for (let i = 0; i < 10; i++) { ctx.rotate(Math.PI / 5); ctx.beginPath(); ctx.moveTo(66, 0); ctx.lineTo(98, 0); ctx.stroke(); }
      ctx.restore();
      // clouds
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 470 + t * (9 + i * 3) + 100) % (W + 500)) - 250;
        const cy = 70 + (i % 2) * 64;
        ctx.fillStyle = 'rgba(139,92,246,.14)';
        ctx.beginPath();
        ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.arc(cx + 36, cy - 12, 40, 0, Math.PI * 2); ctx.arc(cx + 78, cy, 28, 0, Math.PI * 2); ctx.arc(cx + 38, cy + 10, 32, 0, Math.PI * 2);
        ctx.fill();
      }
      // far hills
      ctx.fillStyle = '#0D1530';
      ctx.beginPath(); ctx.moveTo(0, 480);
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 420 - Math.sin(x * 0.004 + 1) * 46 - Math.sin(x * 0.012) * 16);
      ctx.lineTo(W, 500); ctx.lineTo(0, 500); ctx.closePath(); ctx.fill();
      // trees at right
      for (let i = 0; i < 3; i++) {
        const tx = 1320 + i * 110, ty = 470 + (i % 2) * 20, sc2 = 0.9 + (i % 2) * 0.25;
        ctx.fillStyle = '#1B2748'; ctx.fillRect(tx - 10 * sc2, ty - 40 * sc2, 20 * sc2, 90 * sc2);
        ctx.fillStyle = i % 2 ? '#0F2E3A' : '#123A48';
        ctx.beginPath(); ctx.arc(tx, ty - 74 * sc2, 56 * sc2, 0, Math.PI * 2); ctx.arc(tx - 36 * sc2, ty - 44 * sc2, 40 * sc2, 0, Math.PI * 2); ctx.arc(tx + 38 * sc2, ty - 46 * sc2, 42 * sc2, 0, Math.PI * 2); ctx.fill();
      }
      // grass field
      const grass = ctx.createLinearGradient(0, 470, 0, H);
      grass.addColorStop(0, '#08202C'); grass.addColorStop(0.5, '#06121E'); grass.addColorStop(1, '#040A12');
      ctx.fillStyle = grass; ctx.fillRect(0, 470, W, H - 470);
      // winding path
      ctx.fillStyle = '#121C3E';
      ctx.beginPath(); ctx.moveTo(240, 700); ctx.bezierCurveTo(600, 640, 760, 760, 1120, 716); ctx.lineTo(1260, 760); ctx.bezierCurveTo(860, 820, 560, 720, 220, 790); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.55; ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(260, 742); ctx.bezierCurveTo(600, 690, 800, 790, 1180, 738); ctx.stroke();
      ctx.globalAlpha = 1;
      // flowers
      for (let i = 0; i < 34; i++) {
        const fx = (i * 149.3 + 40) % W, fy = 540 + (i * 71.7 % 300);
        if (fx > 220 && fx < 1250 && fy > 660 && fy < 800) continue;
        const sway = Math.sin(t * 2 + i) * 3;
        ctx.fillStyle = i % 4 === 0 ? '#00F0FF' : i % 4 === 1 ? '#A855F7' : i % 4 === 2 ? '#FFB800' : '#7DF3FF';
        ctx.beginPath(); ctx.arc(fx + sway, fy, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(fx + sway, fy, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      // fence (back)
      ctx.strokeStyle = 'rgba(0,240,255,.45)'; ctx.lineWidth = 8;
      for (let fx = 0; fx < W; fx += 64) { ctx.beginPath(); ctx.moveTo(fx + 8, 486); ctx.lineTo(fx + 8, 552); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(0, 506); ctx.lineTo(W, 506); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 536); ctx.lineTo(W, 536); ctx.stroke();
      // doghouse
      drawDoghouse(180, 470);
      // target spotlight / mat
      drawTarget(TARGET_X, TARGET_Y, t);
    }

    function drawDoghouse(x, y) {
      const w = 190, h = 130;
      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x + w / 2, y + h + 12, w * 0.62, 18, 0, 0, Math.PI * 2); ctx.fill();
      // body
      ctx.fillStyle = '#16305A'; ctx.fillRect(x, y + 56, w, h - 24);
      ctx.fillStyle = '#0B1A36'; ctx.fillRect(x - 8, y + h + 24, w + 16, 12);
      // roof
      ctx.fillStyle = '#8B5CF6';
      ctx.beginPath(); ctx.moveTo(x - 24, y + 62); ctx.lineTo(x + w / 2, y); ctx.lineTo(x + w + 24, y + 62); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 4; ctx.stroke();
      // opening
      ctx.fillStyle = '#05070D';
      ctx.beginPath(); ctx.moveTo(x + 58, y + 56 + h - 24); ctx.lineTo(x + 58, y + 110); ctx.quadraticCurveTo(x + w / 2, y + 66, x + w - 58, y + 110); ctx.lineTo(x + w - 58, y + 56 + h - 24); ctx.closePath(); ctx.fill();
      // name plate
      ctx.fillStyle = '#0E1A32'; U.roundRect(ctx, x + 46, y + 66, w - 92, 30, 8); ctx.fill();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('멍멍 하우스', x + w / 2, y + 82);
    }

    function drawTarget(x, y, t) {
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      ctx.beginPath(); ctx.ellipse(x, y + 18, 150, 34, 0, 0, Math.PI * 2); ctx.fill();
      const rg = ctx.createRadialGradient(x, y + 10, 20, x, y + 10, 150);
      rg.addColorStop(0, 'rgba(0,240,255,.4)'); rg.addColorStop(1, 'rgba(0,240,255,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(x, y + 10, 150, 36, 0, 0, Math.PI * 2); ctx.fill();
      // mat
      ctx.fillStyle = 'rgba(139,92,246,.45)'; ctx.beginPath(); ctx.ellipse(x, y + 14, 110, 26, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#A855F7'; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(x, y + 14, 110, 26, 0, 0, Math.PI * 2); ctx.stroke();
      // sign post
      ctx.fillStyle = '#1B2748'; ctx.fillRect(x + 122, y - 138, 10, 160);
      ctx.fillStyle = '#0E1A32'; U.roundRect(ctx, x + 42, y - 190, 156, 74, 12); ctx.fill();
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 4; U.roundRect(ctx, x + 42, y - 190, 156, 74, 12); ctx.stroke();
      ctx.fillStyle = '#00F0FF'; ctx.font = '900 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('WINNER', x + 120, y - 168);
      ctx.font = '900 20px sans-serif'; ctx.fillStyle = '#E8FAFF';
      ctx.fillText(anim && anim.winner ? U.truncate(anim.winner.nickname, 7) : '?', x + 120, y - 140);
      if (anim && (anim.phase === 'run' || anim.phase === 'celebrate') && anim.winner) {
        // pulsing ring at target
        const k = (t * 1.2) % 1;
        ctx.strokeStyle = `rgba(0,240,255,${1 - k})`; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.ellipse(x, y + 14, 110 + k * 70, 26 + k * 18, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }

    /** Cute puppy. mode: 'sit' | 'sleep' | 'run' | 'jump' | 'bark' */
    function drawPuppy(x, y, s, facing, mode, t) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(facing * s, s);

      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath(); ctx.ellipse(0, 2, 74, 14, 0, 0, Math.PI * 2); ctx.fill();

      let legSwing = 0, bodyBob = 0;
      if (mode === 'run') { legSwing = Math.sin(t * 17); bodyBob = -Math.abs(Math.sin(t * 17)) * 10; }
      if (mode === 'jump') { bodyBob = -Math.abs(Math.sin(t * 7)) * 34; }
      if (mode === 'bark') { bodyBob = -Math.abs(Math.sin(t * 9)) * 5; }

      ctx.translate(0, bodyBob);

      const CREAM = '#fef3c7', CREAM_D = '#fde68a', BROWN = '#b45309', BROWN_D = '#92400e', DARK = '#1c1917';

      // tail (behind)
      const wag = Math.sin(t * (mode === 'run' ? 20 : 12)) * 0.5;
      ctx.strokeStyle = CREAM_D; ctx.lineWidth = 16; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-56, -66);
      ctx.quadraticCurveTo(-96, -96 + wag * 18, -84, -128 + wag * 30);
      ctx.stroke();
      ctx.strokeStyle = BROWN; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-84, -128 + wag * 30); ctx.lineTo(-88, -136 + wag * 30); ctx.stroke();
      ctx.lineCap = 'butt';

      // back legs
      const legY = -6;
      for (const [lx, swing] of [[-42, -legSwing], [36, legSwing]]) {
        ctx.save();
        ctx.translate(lx, -34);
        ctx.rotate(swing * (mode === 'run' ? 0.7 : 0));
        ctx.fillStyle = CREAM_D; U.roundRect(ctx, -11, 0, 22, 44, 11); ctx.fill();
        ctx.fillStyle = CREAM; U.roundRect(ctx, -12, 30, 26, 14, 7); ctx.fill();
        ctx.restore();
      }

      // body
      const bodyG = ctx.createLinearGradient(0, -100, 0, -10);
      bodyG.addColorStop(0, CREAM); bodyG.addColorStop(1, CREAM_D);
      ctx.fillStyle = bodyG;
      ctx.beginPath(); ctx.ellipse(0, -58, 66, 46, 0, 0, Math.PI * 2); ctx.fill();
      // brown patch on back
      ctx.fillStyle = BROWN;
      ctx.beginPath(); ctx.ellipse(-26, -78, 30, 20, -0.3, 0, Math.PI * 2); ctx.fill();

      // front legs
      for (const [lx, swing] of [[-14, legSwing], [58, -legSwing]]) {
        ctx.save();
        ctx.translate(lx, -30);
        ctx.rotate(swing * (mode === 'run' ? 0.8 : 0));
        ctx.fillStyle = CREAM;
        U.roundRect(ctx, -11, 0, 22, 42, 11); ctx.fill();
        ctx.strokeStyle = CREAM_D; ctx.lineWidth = 2; U.roundRect(ctx, -11, 0, 22, 42, 11); ctx.stroke();
        ctx.restore();
      }

      // head
      const headX = 60, headY = -96 + (mode === 'bark' ? Math.sin(t * 9) * 4 : 0);
      // ears (floppy, flapping when running)
      const earSwing = mode === 'run' ? Math.sin(t * 17) * 0.45 : (mode === 'sleep' ? 0.15 : 0);
      ctx.save();
      ctx.translate(headX - 22, headY - 22); ctx.rotate(-0.5 - earSwing);
      ctx.fillStyle = BROWN; ctx.beginPath(); ctx.ellipse(0, 22, 16, 34, 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(headX + 26, headY - 22); ctx.rotate(0.45 - earSwing);
      ctx.fillStyle = BROWN_D; ctx.beginPath(); ctx.ellipse(0, 22, 15, 32, -0.15, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // head circle
      ctx.fillStyle = CREAM;
      ctx.beginPath(); ctx.arc(headX, headY, 42, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = CREAM_D; ctx.lineWidth = 3; ctx.stroke();
      // muzzle patch
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(headX + 14, headY + 16, 24, 18, 0, 0, Math.PI * 2); ctx.fill();
      // eyes
      if (mode === 'sleep') {
        ctx.strokeStyle = DARK; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(headX + 2, headY - 6, 7, 0.1, Math.PI - 0.1); ctx.stroke();
        ctx.beginPath(); ctx.arc(headX + 26, headY - 6, 7, 0.1, Math.PI - 0.1); ctx.stroke();
        ctx.lineCap = 'butt';
      } else {
        ctx.fillStyle = DARK;
        ctx.beginPath(); ctx.arc(headX + 4, headY - 8, 6.2, 0, Math.PI * 2); ctx.arc(headX + 28, headY - 8, 6.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(headX + 6, headY - 10, 2.2, 0, Math.PI * 2); ctx.arc(headX + 30, headY - 10, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      // blush
      ctx.fillStyle = 'rgba(244,114,182,.45)';
      ctx.beginPath(); ctx.ellipse(headX - 6, headY + 4, 8, 5, 0, 0, Math.PI * 2); ctx.ellipse(headX + 36, headY + 4, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
      // nose
      ctx.fillStyle = DARK;
      ctx.beginPath(); ctx.ellipse(headX + 17, headY + 8, 9, 6.5, 0, 0, Math.PI * 2); ctx.fill();
      // mouth + tongue
      ctx.strokeStyle = DARK; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(headX + 17, headY + 14); ctx.quadraticCurveTo(headX + 10, headY + 26, headX + 2, headY + 20); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(headX + 17, headY + 14); ctx.quadraticCurveTo(headX + 26, headY + 26, headX + 34, headY + 20); ctx.stroke();
      ctx.lineCap = 'butt';
      if (mode === 'run' || mode === 'bark' || mode === 'jump') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath(); ctx.ellipse(headX + 18, headY + 28, 8, 11, 0, 0, Math.PI * 2); ctx.fill();
      }
      // collar
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(headX - 24, headY + 40, 15, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(headX - 10, headY + 54, 8, 0, Math.PI * 2); ctx.fill();

      ctx.restore();
    }

    function drawCallPhase(t, dt) {
      // barks
      barkT += dt;
      if (barkT > 1.35) {
        barkT = 0;
        bubbles.push({ x: DOG_HOME_X + 96, y: GROUND_Y - 220, text: U.pick(['멍!', '왕! 왕!', '멍멍!']), color: '#1c1917', life: 0, max: 1.1, size: 34, bark: true });
        Q.sfx.tap();
      }
      // caller bubbles from tick data
      bubbleT += dt;
      if (bubbleT > 0.22 && topCallers.length) {
        bubbleT = 0;
        const c = topCallers[Math.floor(Math.random() * topCallers.length)];
        bubbles.push({
          x: 220 + Math.random() * 1160, y: 880,
          text: `${c.nickname} ${U.pick(['와앗!', '이리와!', '멍멍!', '여기야!', '❤️'])} (${c.calls})`,
          color: c.color || '#fff', life: 0, max: 2.0, size: 24
        });
      }
      // ambient hearts
      heartT += dt;
      if (heartT > 0.35) {
        heartT = 0;
        hearts.push({ x: 200 + Math.random() * 1200, y: 840 + Math.random() * 40, vx: (Math.random() - .5) * 30, vy: -70 - Math.random() * 60, size: 14 + Math.random() * 14, life: 0, max: 2.2, color: U.pick(['#fb7185', '#f472b6', '#fda4af']) });
      }
      drawPuppy(DOG_HOME_X, GROUND_Y - 6, 1.05, 1, 'bark', t);
      // ring waves from mouth
      for (let k = 0; k < 2; k++) {
        const pp = ((t * 0.9 + k * 0.5) % 1);
        ctx.strokeStyle = `rgba(255,255,255,${(1 - pp) * 0.7})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(DOG_HOME_X + 130, GROUND_Y - 170, 20 + pp * 70, -0.5, 0.5); ctx.stroke();
      }
    }

    function drawRunOrCelebrate(t, dt) {
      const w = anim.winner;
      const runDur = 1.7;
      if (anim.phase === 'run') {
        anim.t += dt;
        const p = U.easeInOutQuad(U.clamp(anim.t / runDur, 0, 1));
        const x = U.lerp(anim.fromX, anim.toX, p);
        const jump = Math.abs(Math.sin(p * Math.PI * 4)) * 46;
        drawPuppy(x, GROUND_Y - 8 - jump, 1.12, 1, 'run', t);
        if (anim.t >= runDur) {
          anim.phase = 'celebrate'; anim.t = 0;
          if (w) { burstHearts(anim.toX, GROUND_Y - 150, 30); Q.sfx.win(); }
          else Q.sfx.wrong();
        }
      } else {
        anim.t += dt;
        drawPuppy(anim.toX, GROUND_Y - 8, 1.12, -1, w ? 'jump' : 'sit', t);
        if (w && anim.t < 2.4) {
          heartT += dt;
          if (heartT > 0.18) { heartT = 0; hearts.push({ x: anim.toX + (Math.random() - .5) * 220, y: GROUND_Y - 120, vx: (Math.random() - .5) * 120, vy: -140 - Math.random() * 120, size: 18 + Math.random() * 18, life: 0, max: 1.6, color: U.pick(['#fb7185', '#f472b6', '#fde047', '#a78bfa', '#60a5fa']) }); }
        }
      }
    }

    function drawBubbles(dt) {
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]; b.life += dt;
        if (b.life >= b.max) { bubbles.splice(i, 1); continue; }
        if (!b.bark) b.y -= 90 * dt;
        const k = b.life / b.max;
        const a = k < 0.15 ? k / 0.15 : (k > 0.75 ? (1 - k) / 0.25 : 1);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = `900 ${b.size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(b.text).width;
        ctx.fillStyle = b.bark ? 'rgba(255,255,255,.95)' : 'rgba(8,15,35,.72)';
        U.roundRect(ctx, b.x - tw / 2 - 16, b.y - b.size * 0.75, tw + 32, b.size * 1.5, b.size * 0.75); ctx.fill();
        ctx.strokeStyle = b.bark ? '#f59e0b' : 'rgba(255,255,255,.3)'; ctx.lineWidth = 3;
        U.roundRect(ctx, b.x - tw / 2 - 16, b.y - b.size * 0.75, tw + 32, b.size * 1.5, b.size * 0.75); ctx.stroke();
        ctx.fillStyle = b.bark ? '#7c2d12' : (b.color || '#fff');
        ctx.fillText(b.text, b.x, b.y + 1);
        ctx.restore();
      }
    }

    function drawHearts(dt) {
      for (let i = hearts.length - 1; i >= 0; i--) {
        const h = hearts[i]; h.life += dt;
        if (h.life >= h.max) { hearts.splice(i, 1); continue; }
        h.x += h.vx * dt; h.y += h.vy * dt; h.vy += 40 * dt;
        const a = 1 - h.life / h.max;
        ctx.save(); ctx.globalAlpha = a * 0.95;
        ctx.fillStyle = h.color;
        ctx.font = `${h.size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('❤️', h.x, h.y);
        ctx.restore();
      }
    }

    function drawHud(t) {
      // title
      ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, 24, 20, 300, 52, 26); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('🐶 강아지 부르기', 46, 47);

      if (g && g.status === 'calling' && endsAt) {
        const total = Math.max(1, windowMs);
        const left = Math.max(0, endsAt - Date.now());
        const frac = U.clamp(left / total, 0, 1);
        const pw = 560, px = W / 2 - pw / 2;
        ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, px, 20, pw, 64, 32); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.18)'; U.roundRect(ctx, px + 26, 58, pw - 52, 12, 6); ctx.fill();
        ctx.fillStyle = frac < 0.3 ? '#ef4444' : '#fde047';
        U.roundRect(ctx, px + 26, 58, (pw - 52) * frac, 12, 6); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 24px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`⏱ 부르는 시간 ${(left / 1000).toFixed(1)}초 · 총 부르기 ${totalCalls}회`, W / 2, 44);

        // top callers
        if (topCallers.length) {
          const lw = 330, lx = W - lw - 24;
          ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, lx, 92, lw, 24 + topCallers.length * 34, 16); ctx.fill();
          ctx.fillStyle = '#fde047'; ctx.font = '900 19px sans-serif'; ctx.textAlign = 'left';
          ctx.fillText('📣 많이 부른 사람', lx + 18, 114);
          topCallers.forEach((c, i) => {
            const yy = 144 + i * 34;
            ctx.fillStyle = i === 0 ? '#fde047' : '#e2e8f0'; ctx.font = '900 21px sans-serif'; ctx.textAlign = 'left';
            ctx.fillText(`${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1) + '.'} ${U.truncate(c.nickname, 10)}`, lx + 18, yy);
            ctx.textAlign = 'right'; ctx.fillStyle = '#93c5fd';
            ctx.fillText(`${c.calls}회`, lx + lw - 18, yy);
          });
        }
      }

      // winner banner
      if (anim && (anim.phase === 'celebrate' || (anim.phase === 'run' && anim.t > 1.0))) {
        const w = anim.winner;
        const text = w ? `🎉 ${w.nickname} 님이 ${w.calls > 0 ? w.calls + '번 불러 ' : ''}강아지를 불렀습니다!` : '🐶 아무도 부르지 않았어요…';
        ctx.save();
        ctx.font = '900 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(text).width;
        const bw = Math.min(W - 120, tw + 90);
        ctx.fillStyle = 'rgba(8,15,35,.82)'; U.roundRect(ctx, W / 2 - bw / 2, 90, bw, 80, 24); ctx.fill();
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; U.roundRect(ctx, W / 2 - bw / 2, 90, bw, 80, 24); ctx.stroke();
        ctx.fillStyle = '#fde047'; ctx.fillText(text, W / 2, 130);
        ctx.restore();
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      drawPark(time);

      if (g && g.status === 'calling') drawCallPhase(time, dt);
      else if (anim) drawRunOrCelebrate(time, dt);
      else if (g && (g.status === 'ready' || g.status === 'finished')) {
        drawPuppy(DOG_HOME_X, GROUND_Y - 6, 1.05, 1, 'sleep', time);
        // Zzz
        for (let k = 0; k < 3; k++) {
          const pp = ((time * 0.45 + k * 0.33) % 1);
          ctx.save();
          ctx.globalAlpha = (1 - pp) * 0.9;
          ctx.fillStyle = '#db2777'; ctx.font = `900 ${22 + pp * 26}px sans-serif`; ctx.textAlign = 'center';
          ctx.fillText('Z', DOG_HOME_X + 60 + pp * 70, GROUND_Y - 230 - pp * 110);
          ctx.restore();
        }
      }

      drawBubbles(dt);
      drawHearts(dt);
      if (g && (g.status === 'calling' || g.status === 'finished')) drawHud(time);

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
