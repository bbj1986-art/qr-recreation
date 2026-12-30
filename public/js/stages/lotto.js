/* 🎲 로또 추첨기 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.lotto = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let balls = [];              // {label, color, ang, orbit, speed, phase, swirlF, size}
    let drawn = [];              // [{label, order, addedAt}]
    let anim = null;             // {phase:'mix'|'rise'|'zoom'|'show', t, label, order, color}
    let fireworks = [];
    let mixBoost = 0;
    let raf = null, lastTs = 0, time = 0;

    const CX = 600, CY = 520, R = 236;      // dome
    const CHX = 600, CHY = 112, CHR = 74;   // chamber
    const PANEL = { x: 1064, y: 88, w: 496, h: 772 };
    const BALL_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];

    function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function colorFor(label) { return BALL_COLORS[hash(String(label)) % BALL_COLORS.length]; }

    function rebuildBalls() {
      if (!g) { balls = []; return; }
      const preview = g.remainingPreview || [];
      const n = Math.min(g.remaining || 0, 70);
      const size = U.clamp(232 / Math.sqrt(Math.max(8, n)), 12, 30);
      balls = [];
      for (let i = 0; i < n; i++) {
        const label = preview[i] != null ? preview[i] : String(i + 1);
        const h = hash(label + '#' + i);
        balls.push({
          label, color: colorFor(label),
          ang: (h % 628) / 100, orbit: 40 + (h % 54) / 100 * (R - size - 52),
          speed: 0.5 + ((h >> 5) % 60) / 100,
          phase: ((h >> 9) % 628) / 100,
          swirlF: 0.7 + ((h >> 3) % 50) / 100,
          size
        });
      }
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'lotto') return;
      const prevMax = drawn.reduce((m, d) => Math.max(m, d.order), 0);
      const list = (g.drawn || []).map((d) => ({ label: d.label, order: d.order }));
      // keep addedAt for existing
      drawn = list.map((d) => {
        const old = drawn.find((x) => x.order === d.order);
        return old ? old : { ...d, addedAt: time };
      });
      rebuildBalls();
      if (s.phase !== 'lobby') hideIdle();
      else if (list.length === 0 && g.status === 'ready') showIdle();
    }

    function showIdle() {
      if (ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('lotto')}</div>
        <div class="sti-name">로또 추첨기</div>
        <div class="sti-desc">유리 믹서에서 공이 소용돌이치다 챔버로 상승! 번호·이름·참여자 닉네임 추첨</div>
        <div class="sti-hint">▶ 시작을 누르면 첫 번째 공이 뽑힙니다</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function onEvent(name, data) {
      if (name !== 'lotto:ball' || !data) return;
      anim = { phase: 'mix', t: 0, label: String(data.label), order: data.order, color: colorFor(data.label) };
      mixBoost = 1;
      Q.sfx.whoosh();
    }

    function burst(x, y, color) {
      const n = 46;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 90 + Math.random() * 320;
        fireworks.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.9 + Math.random() * 0.9,
          color: Math.random() < 0.75 ? color : Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)],
          size: 3 + Math.random() * 4
        });
      }
      Q.sfx.popper && Q.sfx.popper();
    }

    /* ── draw ── */
    function drawStudio(t) {
      // backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0A0E24'); bg.addColorStop(0.55, '#070A18'); bg.addColorStop(1, '#04060C');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // rotating spotlights
      const cols = ['rgba(0,240,255,.14)', 'rgba(139,92,246,.15)', 'rgba(168,85,247,.11)', 'rgba(0,240,255,.07)'];
      for (let i = 0; i < 4; i++) {
        const ang = Math.sin(t * 0.45 + i * 1.7) * 0.75;
        const ox = 120 + i * 430, oy = -80;
        ctx.save();
        ctx.translate(ox, oy); ctx.rotate(ang + 0.15);
        const beam = ctx.createLinearGradient(0, 0, 0, 1050);
        beam.addColorStop(0, cols[i]); beam.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = beam;
        ctx.beginPath(); ctx.moveTo(-28, 0); ctx.lineTo(28, 0); ctx.lineTo(260, 1050); ctx.lineTo(-260, 1050); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // floor
      const floor = ctx.createLinearGradient(0, 730, 0, H);
      floor.addColorStop(0, 'rgba(0,240,255,.10)'); floor.addColorStop(1, 'rgba(2,6,16,.8)');
      ctx.fillStyle = floor;
      ctx.beginPath(); ctx.ellipse(W / 2, 880, 860, 150, 0, 0, Math.PI * 2); ctx.fill();
      // sparkles
      for (let i = 0; i < 40; i++) {
        const x = (i * 193.7 + 40) % W, y = (i * 97.3 + 30) % (H - 120);
        const a = (Math.sin(t * 2 + i * 1.3) + 1) / 2;
        ctx.fillStyle = `rgba(255,255,255,${0.05 + a * 0.2})`;
        ctx.beginPath(); ctx.arc(x, y, 1.3 + a * 1.6, 0, Math.PI * 2); ctx.fill();
      }
      // title & pool info
      ctx.fillStyle = 'rgba(8,15,35,.7)'; U.roundRect(ctx, 24, 20, 380, 54, 27); ctx.fill();
      ctx.strokeStyle = 'rgba(0,240,255,.55)'; ctx.lineWidth = 2; U.roundRect(ctx, 24, 20, 380, 54, 27); ctx.stroke();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 27px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('로또 추첨기', 46, 48);
      if (g) {
        ctx.fillStyle = 'rgba(8,15,35,.65)'; U.roundRect(ctx, 24, 82, 380, 40, 20); ctx.fill();
        ctx.fillStyle = '#a5b4fc'; ctx.font = '800 19px sans-serif';
        ctx.fillText(`풀 ${g.poolSize}개 · 남은 공 ${g.remaining}개 · 뽑은 공 ${(g.drawn || []).length}/${g.drawCount}`, 46, 103);
      }
    }

    function drawDome(t) {
      // pedestal
      ctx.fillStyle = '#0E1424';
      ctx.beginPath(); ctx.moveTo(CX - 130, CY + R - 24); ctx.lineTo(CX + 130, CY + R - 24); ctx.lineTo(CX + 96, CY + R + 84); ctx.lineTo(CX - 96, CY + R + 84); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('LOTTO', CX, CY + R + 34);

      // glass sphere back
      const glass = ctx.createRadialGradient(CX - 70, CY - 90, 30, CX, CY, R);
      glass.addColorStop(0, 'rgba(0,240,255,.22)'); glass.addColorStop(0.6, 'rgba(139,92,246,.12)'); glass.addColorStop(1, 'rgba(12,24,64,.3)');
      ctx.fillStyle = glass; ctx.beginPath(); ctx.arc(CX, CY, R, 0, Math.PI * 2); ctx.fill();

      // balls inside dome
      ctx.save();
      ctx.beginPath(); ctx.arc(CX, CY, R - 6, 0, Math.PI * 2); ctx.clip();
      const speedMul = 1 + mixBoost * 2.6;
      const sorted = balls.slice().sort((a, b) => b.size - a.size);
      for (const b of sorted) {
        const ang = b.ang + t * b.speed * speedMul;
        const rad = b.orbit * (0.62 + 0.38 * Math.sin(t * b.swirlF * speedMul + b.phase));
        const x = CX + Math.cos(ang) * rad;
        const y = CY + Math.sin(ang) * rad * 0.94 + Math.sin(t * 2.2 + b.phase) * 3;
        drawBall(x, y, b.size, b.color, b.label);
      }
      ctx.restore();

      if (g && g.remaining > 70) {
        ctx.fillStyle = 'rgba(8,15,35,.7)'; U.roundRect(ctx, CX - 108, CY + R - 56, 216, 36, 18); ctx.fill();
        ctx.fillStyle = '#e0e7ff'; ctx.font = '800 18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`+ ${g.remaining - 70}개 공 더 있음`, CX, CY + R - 38);
      }

      // glass rim
      ctx.strokeStyle = 'rgba(0,240,255,.75)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(CX, CY, R, 0, Math.PI * 2); ctx.stroke();
      // highlight
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 12; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(CX, CY, R - 22, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
      ctx.lineCap = 'butt';
      // collar
      ctx.fillStyle = '#0E1424'; U.roundRect(ctx, CX - 78, CY + R - 14, 156, 34, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(0,240,255,.4)'; ctx.lineWidth = 2; U.roundRect(ctx, CX - 78, CY + R - 14, 156, 34, 12); ctx.stroke();

      // chute tube
      const tubeTop = CHY + CHR - 4, tubeBot = CY - R + 8;
      const rising = anim && anim.phase === 'rise';
      const tubeGlow = rising ? 1 : 0.22;
      const tg = ctx.createLinearGradient(CX - 20, 0, CX + 20, 0);
      tg.addColorStop(0, 'rgba(226,232,240,.28)'); tg.addColorStop(0.5, `rgba(253,224,71,${0.28 * tubeGlow + 0.06})`); tg.addColorStop(1, 'rgba(226,232,240,.28)');
      ctx.fillStyle = 'rgba(30,41,59,.55)';
      ctx.fillRect(CX - 20, tubeTop, 40, tubeBot - tubeTop);
      ctx.fillStyle = tg;
      ctx.fillRect(CX - 20, tubeTop, 40, tubeBot - tubeTop);
      ctx.strokeStyle = `rgba(226,232,240,${0.4 + tubeGlow * 0.5})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(CX - 20, tubeTop); ctx.lineTo(CX - 20, tubeBot); ctx.moveTo(CX + 20, tubeTop); ctx.lineTo(CX + 20, tubeBot); ctx.stroke();

      // chamber
      const chr = CHR;
      const cg = ctx.createRadialGradient(CHX - 20, CHY - 24, 8, CHX, CHY, chr);
      cg.addColorStop(0, 'rgba(219,234,254,.35)'); cg.addColorStop(0.6, 'rgba(125,211,252,.12)'); cg.addColorStop(1, 'rgba(30,64,175,.25)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(CHX, CHY, chr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(226,232,240,.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(CHX, CHY, chr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(CHX, CHY, chr - 10, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();

      // chamber resting ball (last drawn)
      if (drawn.length > 0 && (!anim || anim.phase === 'mix' || anim.phase === 'rise')) {
        const last = drawn[drawn.length - 1];
        drawBall(CHX, CHY, 40, colorFor(last.label), last.label);
      }

      // rising ball
      if (anim && anim.phase === 'rise') {
        const p = U.easeInOutQuad(Math.min(1, anim.t / 0.95));
        const y = U.lerp(CY - R + 6, CHY, p);
        drawBall(CHX, y, 34, anim.color, anim.label);
      }
      // zoomed big ball
      if (anim && (anim.phase === 'zoom' || anim.phase === 'show')) {
        const z = anim.phase === 'zoom' ? U.easeOutBack(Math.min(1, anim.t / 0.55)) : 1;
        // dark backdrop
        ctx.fillStyle = `rgba(3,6,18,${0.72 * Math.min(1, z)})`; ctx.fillRect(0, 0, W, H);
        // rotating rays
        ctx.save();
        ctx.translate(W / 2, 380);
        ctx.rotate(t * 0.4);
        for (let i = 0; i < 12; i++) {
          ctx.rotate(Math.PI / 6);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(253,224,71,.10)' : 'rgba(168,85,247,.10)';
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(560, -70); ctx.lineTo(560, 70); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
        const size = 74 + 86 * z;
        // glow halo
        const halo = ctx.createRadialGradient(W / 2, 380, size * 0.6, W / 2, 380, size * 2.4);
        halo.addColorStop(0, U.rgba(anim.color, 0.55)); halo.addColorStop(1, U.rgba(anim.color, 0));
        ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(W / 2, 380, size * 2.4, 0, Math.PI * 2); ctx.fill();
        drawBall(W / 2, 380, size, anim.color, anim.label, true);
        if (anim.phase === 'show') {
          const pulse = 1 + Math.sin(t * 5) * 0.03;
          ctx.save();
          ctx.translate(W / 2, 625); ctx.scale(pulse, pulse);
          ctx.fillStyle = 'rgba(8,15,35,.78)'; U.roundRect(ctx, -330, -62, 660, 124, 26); ctx.fill();
          ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; U.roundRect(ctx, -330, -62, 660, 124, 26); ctx.stroke();
          ctx.fillStyle = '#fde047'; ctx.font = '900 30px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(`🎉 ${anim.order}번째 당첨!`, 0, -26);
          ctx.fillStyle = '#fff'; ctx.font = '900 50px sans-serif';
          ctx.fillText(U.truncate(anim.label, 14), 0, 24);
          ctx.restore();
        }
      }
    }

    function drawBall(x, y, size, color, label, big) {
      const g1 = ctx.createRadialGradient(x - size * 0.35, y - size * 0.4, size * 0.1, x, y, size);
      g1.addColorStop(0, U.shade(color, 0.55)); g1.addColorStop(0.55, color); g1.addColorStop(1, U.shade(color, -0.35));
      ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1.4, size * 0.09);
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.stroke();
      // inner highlight
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.ellipse(x - size * 0.35, y - size * 0.4, size * 0.26, size * 0.16, -0.6, 0, Math.PI * 2); ctx.fill();
      if (size >= 13) {
        // white number disc
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.beginPath(); ctx.arc(x, y, size * 0.66, 0, Math.PI * 2); ctx.fill();
        const txt = U.truncate(String(label), big ? 4 : (size >= 22 ? 3 : 2));
        let fs = size * (txt.length >= 3 ? 0.5 : 0.78);
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 ${fs}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(txt, x, y + fs * 0.06);
      }
    }

    function drawPanel(t) {
      const P = PANEL;
      ctx.fillStyle = 'rgba(10,16,36,.82)';
      U.roundRect(ctx, P.x, P.y, P.w, P.h, 26); ctx.fill();
      ctx.strokeStyle = 'rgba(0,240,255,.5)'; ctx.lineWidth = 3; U.roundRect(ctx, P.x, P.y, P.w, P.h, 26); ctx.stroke();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 30px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('추첨 결과', P.x + 28, P.y + 44);
      const total = g ? g.drawCount : 6;
      ctx.textAlign = 'right'; ctx.fillStyle = '#a5b4fc'; ctx.font = '800 20px sans-serif';
      ctx.fillText(`${drawn.length} / ${total}`, P.x + P.w - 28, P.y + 46);

      if (drawn.length === 0) {
        ctx.textAlign = 'center'; ctx.fillStyle = '#64748b'; ctx.font = '800 22px sans-serif';
        ctx.fillText('아직 뽑힌 공이 없습니다', P.x + P.w / 2, P.y + 170);
        ctx.font = '600 18px sans-serif';
        ctx.fillText('공이 하나씩 이곳에 기록됩니다', P.x + P.w / 2, P.y + 204);
        return;
      }
      const cols = 2, cw = (P.w - 28 * 2 - 14) / cols, ch = 58, gap = 10;
      const maxShow = 16;
      const list = drawn.slice(-maxShow);
      list.forEach((d, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = P.x + 28 + col * (cw + 14);
        const y = P.y + 82 + row * (ch + gap);
        const newest = i === list.length - 1;
        const age = time - (d.addedAt || 0);
        const pop = newest ? 1 + Math.max(0, 1 - age * 2.2) * 0.08 : 1;
        ctx.save();
        ctx.translate(x + cw / 2, y + ch / 2); ctx.scale(pop, pop);
        ctx.fillStyle = newest ? 'rgba(0,240,255,.18)' : 'rgba(20,28,50,.85)';
        U.roundRect(ctx, -cw / 2, -ch / 2, cw, ch, 14); ctx.fill();
        ctx.strokeStyle = newest ? '#00F0FF' : 'rgba(0,240,255,.22)'; ctx.lineWidth = newest ? 3 : 2;
        U.roundRect(ctx, -cw / 2, -ch / 2, cw, ch, 14); ctx.stroke();
        // order badge
        ctx.fillStyle = colorFor(d.label);
        ctx.beginPath(); ctx.arc(-cw / 2 + 30, 0, 19, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 17px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(d.order), -cw / 2 + 30, 1);
        ctx.textAlign = 'left'; ctx.fillStyle = '#f8fafc'; ctx.font = '900 27px sans-serif';
        ctx.fillText(U.truncate(d.label, 9), -cw / 2 + 60, 1);
        ctx.restore();
      });
      if (drawn.length > maxShow) {
        ctx.textAlign = 'center'; ctx.fillStyle = '#94a3b8'; ctx.font = '700 17px sans-serif';
        ctx.fillText(`… 외 ${drawn.length - maxShow}개`, P.x + P.w / 2, P.y + P.h - 24);
      }
    }

    function drawFireworks(dt) {
      for (let i = fireworks.length - 1; i >= 0; i--) {
        const p = fireworks[i];
        p.life += dt;
        if (p.life >= p.max) { fireworks.splice(i, 1); continue; }
        p.vy += 170 * dt; p.vx *= (1 - 1.1 * dt); p.vy *= (1 - 0.5 * dt);
        p.x += p.vx * dt; p.y += p.vy * dt;
        const a = 1 - p.life / p.max;
        ctx.globalAlpha = a; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.7), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      mixBoost = Math.max(0, mixBoost - dt * 0.55);

      if (anim) {
        anim.t += dt;
        if (anim.phase === 'mix' && anim.t >= 1.25) { anim.phase = 'rise'; anim.t = 0; Q.sfx.click(); }
        else if (anim.phase === 'rise' && anim.t >= 0.95) { anim.phase = 'zoom'; anim.t = 0; Q.sfx.tick(); }
        else if (anim.phase === 'zoom' && anim.t >= 0.55) {
          anim.phase = 'show'; anim.t = 0;
          const cx = W / 2, cy = 380;
          for (let k = 0; k < 5; k++) {
            const a = Math.random() * Math.PI * 2, r = 220 + Math.random() * 160;
            setTimeout(() => { if (anim && anim.phase === 'show') burst(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, anim.color); }, k * 170);
          }
          Q.sfx.win();
        }
      }

      drawStudio(time);
      drawDome(time);
      if (!(anim && (anim.phase === 'zoom' || anim.phase === 'show'))) {
        // panel hidden? keep visible on right
      }
      if (!(anim && (anim.phase === 'zoom' || anim.phase === 'show'))) drawPanel(time);
      drawFireworks(dt);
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
