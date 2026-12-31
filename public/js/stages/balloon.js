/* 🎈 풍선 터뜨리기 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.balloon = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let balloons = [];
    let burstFx = [];
    let floaters = [];
    let confetti = [];
    let spawned = 0;
    let total = 0, popped = 0;
    let counts = {};         // id -> {nickname, count}
    let spawnTimer = 0, spawnInterval = 0.55;
    let podiumShown = false;
    let raf = null, lastTs = 0, time = 0;
    let uid = 0;

    const BALLOON_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e', '#a855f7'];
    const SPAWN_MS = { easy: 800, normal: 550, hard: 350 };

    function resetGame() {
      balloons = []; burstFx = []; floaters = []; confetti = [];
      spawned = 0; counts = {}; spawnTimer = 0; podiumShown = false;
      if (ui) ui.innerHTML = '';
    }

    function spawnBalloon(initial) {
      const r = 30 + Math.random() * 22;
      const color = BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)];
      const x = r + 40 + Math.random() * (W - (r + 40) * 2);
      const y = initial ? U.rand(H * 0.35, H + 40) : H + r + 30 + Math.random() * 120;
      balloons.push({
        id: ++uid, x, y, r, color, phase: Math.random() * Math.PI * 2,
        speed: 26 + Math.random() * 34, sway: 18 + Math.random() * 26,
        alive: true, born: time
      });
      spawned++;
    }

    function popBalloon(b, nickname, color, points, isHost) {
      b.alive = false;
      // burst particles
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2, sp = 80 + Math.random() * 260;
        burstFx.push({ x: b.x, y: b.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.5 + Math.random() * 0.35, color: b.color, size: 4 + Math.random() * 5 });
      }
      const txt = isHost ? `💥 호스트` : `+${points} ${U.truncate(nickname, 8)}`;
      floaters.push({ x: b.x, y: b.y - b.r, text: txt, color: isHost ? '#e2e8f0' : (color || '#fde047'), life: 0, max: 1.0 });
      Q.sfx.pop();
    }

    function showIdle() {
      if (ui.querySelector('.stage-title-idle') || podiumShown) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('balloon')}</div>
        <div class="sti-name">풍선 터뜨리기</div>
        <div class="sti-desc">관객은 /play 화면을 두드리고, 무대의 풍선을 직접 클릭해도 터집니다!</div>
        <div class="sti-hint">▶ 시작을 누르면 풍선이 쏟아져요</div>
      </div>`;
    }

    function showPodium(results) {
      if (podiumShown) return;
      podiumShown = true;
      const top = (results || []).slice(0, 3).map((r) => ({ rank: r.rank, name: r.nickname, color: '#ffffff', detail: `${r.count}개 터뜨림` }));
      ui.innerHTML = U.podiumHtml({
        title: '풍선 터뜨리기 결과',
        subtitle: `총 ${total}개 풍선 · 가장 빠른 손가락은?`,
        top,
        fullLabel: (results || []).length > 3 ? '전체 순위 보기' : null
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = () => {
        const rows = results.map((r) => `<tr class="${r.rank <= 3 ? 'top' : ''}"><td class="r-rank">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</td><td>${r.isSim ? '<span class="tag-sim">연습</span>' : ''}${U.escapeHtml(r.nickname)}</td><td class="r-num">${r.count}개</td></tr>`).join('');
        host.showRankModal('풍선 터뜨리기 전체 순위', `<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th style="text-align:right">터뜨린 풍선</th></tr></thead><tbody>${rows}</tbody></table>`);
      };
      confetti = [];
      for (let i = 0; i < 140; i++) confetti.push({ x: Math.random() * W, y: -20 - Math.random() * 400, vx: (Math.random() - .5) * 80, vy: 130 + Math.random() * 190, rot: Math.random() * 6, vr: (Math.random() - .5) * 8, w: 9 + Math.random() * 10, h: 6 + Math.random() * 7, color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)] });
      Q.sfx.win();
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'balloon') return;
      const diff = (s.settings && s.settings.difficulty) || 'normal';
      spawnInterval = (SPAWN_MS[diff] || 550) / 1000;
      if (g.total != null) total = g.total;
      if (g.status === 'ready') { resetGame(); total = g.total || 0; popped = 0; }
      if (g.status === 'playing') {
        total = g.total; popped = g.popped;
        hideIdle();
        if (g.total > 80) spawnInterval *= 0.55;
      }
      if (g.status === 'finished' && g.results) {
        popped = g.total;
        hideIdle();
        showPodium(g.results);
      } else if (s.phase !== 'lobby') {
        hideIdle();
      }
      if (s.phase === 'lobby' && g.status === 'ready') showIdle();
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function onEvent(name, data) {
      if (name === 'balloon:pop' && data) {
        if (data.total) total = data.total;
        popped = data.popped;
        const alive = balloons.filter((b) => b.alive);
        if (alive.length > 0) {
          const b = alive[Math.floor(Math.random() * alive.length)];
          popBalloon(b, data.nickname, data.color, data.points, !!data.host);
          if (data.popper) {
            counts[data.popper] = { nickname: data.nickname, count: data.myPops, color: data.color };
          }
        }
      }
      if (name === 'balloon:finish' && data && data.results) showPodium(data.results);
    }

    /* ── drawing ── */
    function drawSky(t) {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#05070D'); sky.addColorStop(0.45, '#0B1228'); sky.addColorStop(0.82, '#1E1148');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      // sun
      const sx = 1420, sy = 110;
      const glow = ctx.createRadialGradient(sx, sy, 20, sx, sy, 220);
      glow.addColorStop(0, 'rgba(0,240,255,.55)'); glow.addColorStop(0.4, 'rgba(139,92,246,.32)'); glow.addColorStop(1, 'rgba(139,92,246,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sx, sy, 220, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7DF3FF'; ctx.beginPath(); ctx.arc(sx, sy, 56, 0, Math.PI * 2); ctx.fill();
      // rotating rays
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(t * 0.15);
      ctx.strokeStyle = 'rgba(0,240,255,.4)'; ctx.lineWidth = 5;
      for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(78, 0); ctx.lineTo(112 + (i % 2) * 18, 0); ctx.stroke(); }
      ctx.restore();
      // clouds
      for (let i = 0; i < 5; i++) {
        const cx = ((i * 420 + t * (12 + i * 4) + 80) % (W + 480)) - 240;
        const cy = 70 + (i % 3) * 72;
        ctx.fillStyle = 'rgba(139,92,246,.14)';
        ctx.beginPath();
        ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.arc(cx + 40, cy - 14, 44, 0, Math.PI * 2); ctx.arc(cx + 86, cy, 32, 0, Math.PI * 2); ctx.arc(cx + 42, cy + 12, 36, 0, Math.PI * 2);
        ctx.fill();
      }
      // hills & grass
      ctx.fillStyle = '#0D1530';
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 760 - Math.sin(x * 0.004 + 1.2) * 50 - Math.sin(x * 0.011) * 18);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#131F45';
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 840 - Math.sin(x * 0.006 + 3) * 26);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      // little flowers
      for (let i = 0; i < 26; i++) {
        const fx = (i * 157.3 + 30) % W, fy = 850 + (i * 37 % 40);
        ctx.fillStyle = i % 3 === 0 ? '#00F0FF' : i % 3 === 1 ? '#A855F7' : '#FFB800';
        ctx.beginPath(); ctx.arc(fx, fy, 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    function drawBalloon(b, t) {
      const y = b.y;
      // string
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(b.x, y + b.r * 1.12);
      ctx.bezierCurveTo(b.x + Math.sin(t * 2 + b.phase) * 14, y + b.r * 1.5, b.x - Math.sin(t * 2 + b.phase) * 14, y + b.r * 2.0, b.x + Math.sin(t * 2.4 + b.phase) * 8, y + b.r * 2.6);
      ctx.stroke();
      // knot
      ctx.fillStyle = U.shade(b.color, -0.25);
      ctx.beginPath(); ctx.moveTo(b.x - 8, y + b.r * 1.02); ctx.lineTo(b.x + 8, y + b.r * 1.02); ctx.lineTo(b.x, y + b.r * 1.24); ctx.closePath(); ctx.fill();
      // body
      const g1 = ctx.createRadialGradient(b.x - b.r * 0.35, y - b.r * 0.42, b.r * 0.12, b.x, y, b.r * 1.15);
      g1.addColorStop(0, U.shade(b.color, 0.65)); g1.addColorStop(0.5, b.color); g1.addColorStop(1, U.shade(b.color, -0.32));
      ctx.fillStyle = g1;
      ctx.beginPath(); ctx.ellipse(b.x, y, b.r * 0.92, b.r * 1.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = U.rgba('#ffffff', 0.55); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(b.x, y, b.r * 0.92, b.r * 1.1, 0, 0, Math.PI * 2); ctx.stroke();
      // highlight
      ctx.fillStyle = 'rgba(255,255,255,.45)';
      ctx.beginPath(); ctx.ellipse(b.x - b.r * 0.34, y - b.r * 0.42, b.r * 0.22, b.r * 0.34, -0.5, 0, Math.PI * 2); ctx.fill();
    }

    function drawHud(t) {
      // top-left title
      ctx.fillStyle = 'rgba(14,20,36,.85)'; U.roundRect(ctx, 24, 20, 330, 52, 26); ctx.fill();
      ctx.strokeStyle = 'rgba(0,240,255,.4)'; ctx.lineWidth = 2; U.roundRect(ctx, 24, 20, 330, 52, 26); ctx.stroke();
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('풍선 터뜨리기', 46, 47);
      // progress pill top-center
      const remain = Math.max(0, total - popped);
      const pw = 460, px = W / 2 - pw / 2;
      ctx.fillStyle = 'rgba(14,20,36,.85)'; U.roundRect(ctx, px, 20, pw, 58, 29); ctx.fill();
      ctx.fillStyle = 'rgba(0,240,255,.14)'; U.roundRect(ctx, px + 22, 56, pw - 44, 10, 5); ctx.fill();
      ctx.fillStyle = '#00F0FF'; U.roundRect(ctx, px + 22, 56, (pw - 44) * U.clamp(popped / Math.max(1, total), 0, 1), 10, 5); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 22px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`남은 풍선 ${remain}개 / 전체 ${total}개`, W / 2, 43);
      // top-right leaderboard
      const list = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 3);
      if (list.length) {
        const lw = 300, lx = W - lw - 24;
        ctx.fillStyle = 'rgba(14,20,36,.85)'; U.roundRect(ctx, lx, 20, lw, 20 + list.length * 30 + 10, 16); ctx.fill();
        list.forEach((c, i) => {
          const yy = 48 + i * 30;
          ctx.fillStyle = i === 0 ? '#00F0FF' : '#E2E8F0'; ctx.font = '900 20px sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(`${i + 1}  ${U.truncate(c.nickname, 10)}`, lx + 16, yy);
          ctx.textAlign = 'right'; ctx.fillStyle = '#7DF3FF'; ctx.fillText(`${c.count}개`, lx + lw - 16, yy);
        });
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      // spawn
      if (g && g.status === 'playing') {
        const aliveCount = balloons.filter((b) => b.alive).length;
        spawnTimer -= dt;
        const desiredAlive = Math.min(total - spawned, Math.max(8, Math.min(16, total)));
        if (spawnTimer <= 0 && spawned < total && aliveCount < desiredAlive + 6) {
          spawnBalloon(spawned < 10);
          spawnTimer = spawnInterval;
        }
        // also top up if empty for a while
        if (aliveCount === 0 && spawned < total && spawnTimer <= 0) { spawnBalloon(true); spawnTimer = spawnInterval * 0.6; }
      }

      // update balloons
      for (const b of balloons) {
        if (!b.alive) continue;
        b.y -= b.speed * dt;
        b.x += Math.sin(time * 1.3 + b.phase) * b.sway * dt;
        if (b.y < -b.r * 2.8) {
          if (spawned < total) { b.y = H + b.r * 2.6; b.x = b.r + 40 + Math.random() * (W - (b.r + 40) * 2); }
          else { b.y = H + b.r + 60; b.speed = Math.max(12, b.speed * 0.5); }
        }
      }
      balloons = balloons.filter((b) => b.alive || b.deadAt === undefined);

      drawSky(time);
      for (const b of balloons) if (b.alive) drawBalloon(b, time);

      // burst particles
      for (let i = burstFx.length - 1; i >= 0; i--) {
        const p = burstFx[i]; p.life += dt;
        if (p.life >= p.max) { burstFx.splice(i, 1); continue; }
        p.vy += 300 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const a = 1 - p.life / p.max;
        ctx.globalAlpha = a; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // floating score texts
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i]; f.life += dt;
        if (f.life >= f.max) { floaters.splice(i, 1); continue; }
        const k = f.life / f.max;
        ctx.save();
        ctx.globalAlpha = 1 - k * k;
        ctx.translate(f.x, f.y - k * 84);
        const s = 1 + Math.max(0, 0.3 - k) * 1.6;
        ctx.scale(s, s);
        ctx.font = '900 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(8,15,35,.85)';
        ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
        ctx.restore();
      }

      if (g && (g.status === 'playing' || g.status === 'finished')) drawHud(time);

      // confetti
      for (const c of confetti) {
        c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
        if (c.y > H + 20) { c.y = -20; c.x = Math.random() * W; }
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
        ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore();
      }
    }
    raf = requestAnimationFrame(loop);

    function onPointer(e) {
      if (g && g.status === 'playing' && state && state.phase === 'playing') host.send('balloon:popHost', {});
    }
    sc.canvas.addEventListener('pointerdown', onPointer);

    return {
      update: applyState,
      tick() {},
      event: onEvent,
      destroy() { cancelAnimationFrame(raf); sc.canvas.removeEventListener('pointerdown', onPointer); sc.destroy(); ui.remove(); }
    };
  };
})();
