/* 🏎️ 팀 카트 레이스 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.kart = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let order = [];
    let live = new Map(); // id -> {dist, v, finishTime, lapsDone, prevV, splash}
    let infoById = new Map();
    let standings = [];
    let displayIds = [];
    let displayAt = 0, displayDirty = true;
    let frame = { status: 'ready', countdown: 0, elapsed: 0, laps: 3 };
    let confetti = [];
    let podiumShown = false;
    let raf = null, lastTs = 0, time = 0;
    let prevCountSec = -1, prevStatus = 'ready';
    const DISPLAY_MAX = 32;
    let restCount = 0;

    /* ── circuit path (closed curvy oval) ── */
    const N = 720;
    const path = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const x = 800 + 560 * Math.cos(a) + 80 * Math.cos(2 * a + 0.5);
      const y = 482 + 258 * Math.sin(a) + 54 * Math.sin(2 * a - 0.3);
      path.push({ x, y });
    }
    const trackPath = new Path2D();
    trackPath.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < N; i++) trackPath.lineTo(path[i].x, path[i].y);
    trackPath.closePath();

    function samplePath(u) {
      const f = (((u % 1) + 1) % 1) * N;
      const i = Math.floor(f), k = f - i;
      const p0 = path[i % N], p1 = path[(i + 1) % N];
      return { x: U.lerp(p0.x, p1.x, k), y: U.lerp(p0.y, p1.y, k), ang: Math.atan2(p1.y - p0.y, p1.x - p0.x) };
    }

    /* ── data ── */
    function syncRacers(snap) {
      order = (snap && snap.racers) ? snap.racers.map((r) => ({ ...r })) : [];
      const ids = new Set(order.map((r) => r.id));
      for (const id of [...live.keys()]) if (!ids.has(id)) live.delete(id);
      for (const r of order) if (!live.has(r.id)) live.set(r.id, { dist: 0, v: 0, finishTime: null, lapsDone: 0, prevV: 0, splash: 0 });
      rebuildIndex();
    }
    function rebuildIndex() {
      infoById = new Map();
      for (const r of order) infoById.set(r.id, r);
      displayAt = 0; displayDirty = true;
    }
    function refreshStandings() {
      standings = order.map((r) => r.id).sort((a, b) => {
        const la = live.get(a) || {}, lb = live.get(b) || {};
        const fa = la.finishTime, fb = lb.finishTime;
        if (fa != null || fb != null) return (fa == null ? 1 : fb == null ? -1 : fa - fb);
        return (lb.dist || 0) - (la.dist || 0);
      });
      if (standings.length <= DISPLAY_MAX) {
        if (displayDirty || displayIds.length !== standings.length) { displayIds = standings.slice(); displayDirty = false; }
        restCount = 0;
      } else {
        restCount = standings.length - DISPLAY_MAX;
        if (displayDirty || time - displayAt >= 1.2) { displayAt = time; displayDirty = false; displayIds = standings.slice(0, DISPLAY_MAX); }
      }
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'kart') return;
      const sig = (g.racers || []).map((r) => r.id).join(',');
      if (sig !== order.map((r) => r.id).join(',')) {
        syncRacers(g);
        live.forEach((l) => { l.dist = 0; l.v = 0; l.finishTime = null; l.lapsDone = 0; l.prevV = 0; l.splash = 0; });
      } else {
        order = (g.racers || []).map((r) => ({ ...r }));
        rebuildIndex();
      }
      frame.status = g.status; frame.countdown = g.countdown; frame.elapsed = g.elapsed; frame.laps = g.laps || 3;
      if (g.status === 'countdown' || g.status === 'ready') {
        live.forEach((l) => { l.dist = 0; l.v = 0; l.finishTime = null; l.lapsDone = 0; l.prevV = 0; l.splash = 0; });
        standings = []; displayIds = []; displayDirty = true;
      }
      if (s.phase === 'finished' && g.results) showPodium(g.results); else hidePodium();
      if (s.phase !== 'lobby') hideIdle();
      if (s.phase === 'lobby' && g.status === 'ready') showIdle();
    }

    function showIdle() {
      if (podiumShown || ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('kart')}</div>
        <div class="sti-name">팀 카트 레이스</div>
        <div class="sti-desc">관객은 /play 화면을 두드려 카트를 부스트! 3랩을 먼저 완주하라</div>
        <div class="sti-hint">▶ 시작을 누르면 3초 카운트다운 후 출발</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function showPodium(results) {
      if (podiumShown) return;
      podiumShown = true; hideIdle();
      const diffLabel = (state.settings && Q.DIFFICULTIES.find((d) => d.id === state.settings.difficulty) || {}).label || '';
      const top = results.slice(0, 3).map((r) => ({ rank: r.rank, name: r.name, color: r.color, detail: r.finishTime != null ? U.formatTime(r.finishTime) : '미완주' }));
      ui.innerHTML = U.podiumHtml({
        title: '카트 레이스 결과',
        subtitle: `3랩 · ${state.settings.teamMode ? '단체전' : '개인전'} · 난이도 ${diffLabel}`,
        top, fullLabel: '전체 순위 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = () => {
        const medal = (r) => String(r);
        const rows = results.map((r) =>
          `<tr class="${r.rank <= 3 ? 'top' : ''}"><td class="r-rank">${medal(r.rank)}</td><td><span class="r-color" style="background:${U.escapeHtml(r.color)}"></span>${U.escapeHtml(r.name)}${r.isSim ? ' <span class="tag-sim">연습</span>' : ''}${r.isTeam ? ' <small>(팀)</small>' : ''}${r.isBot ? ' <small>(AI)</small>' : ''}</td><td>${r.finishTime != null ? U.formatTime(r.finishTime) : `미완주 (${r.dist}m)`}</td><td class="r-num">${r.taps}회</td></tr>`
        ).join('');
        host.showRankModal('카트 레이스 전체 순위', `<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th>기록</th><th style="text-align:right">부스트</th></tr></thead><tbody>${rows}</tbody></table>`);
      };
      confetti = [];
      for (let i = 0; i < 190; i++) confetti.push({ x: Math.random() * W, y: -30 - Math.random() * H * 0.7, vx: (Math.random() - .5) * 90, vy: 140 + Math.random() * 200, rot: Math.random() * 6, vr: (Math.random() - .5) * 8, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8, color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)] });
      Q.sfx.win();
    }
    function hidePodium() {
      if (!podiumShown) return;
      podiumShown = false;
      const p = ui.querySelector('[data-podium]');
      if (p) p.remove();
    }

    function onTick(f) {
      if (!f || f.t !== 'kart') return;
      frame.status = f.status; frame.countdown = f.countdown; frame.elapsed = f.elapsed; frame.laps = f.laps || 3;
      if (f.status === 'racing' && prevStatus === 'countdown') Q.sfx.go();
      prevStatus = f.status;
      if (Array.isArray(f.racers)) {
        for (const row of f.racers) {
          const [id, dist, v, ft, lapsDone] = row;
          const l = live.get(id); if (!l) continue;
          if (v > l.prevV + 0.45) l.splash = 1;
          l.prevV = v; l.dist = dist; l.v = v; l.finishTime = ft; l.lapsDone = lapsDone;
        }
        if (order.length) refreshStandings();
      }
    }

    /* ── drawing ── */
    function drawField(t) {
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#070C18'); bg.addColorStop(1, '#0A1126');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // mowing stripes
      ctx.fillStyle = 'rgba(0,240,255,.03)';
      for (let x = 0; x < W; x += 160) ctx.fillRect(x, 0, 80, H);
      // infield lake
      const lake = ctx.createRadialGradient(790, 470, 20, 790, 470, 190);
      lake.addColorStop(0, '#0B4A66'); lake.addColorStop(1, '#051A2E');
      ctx.fillStyle = lake;
      ctx.beginPath(); ctx.ellipse(790, 470, 170, 118, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,240,255,.65)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(790, 470, 170, 118, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(0,240,255,.28)';
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(720 + k * 55, 450 + k * 14 + Math.sin(t * 2 + k) * 4, 26, 4, 0, 0, Math.PI * 2); ctx.fill(); }
      // infield tree & text
      drawTree(790, 430, 1.0);
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(5,7,13,.8)'; ctx.lineWidth = 8;
      ctx.strokeText('KART RACE', 790, 530); ctx.fillText('KART RACE', 790, 530);

      // grandstand bottom
      ctx.fillStyle = '#0A0F1E'; U.roundRect(ctx, 300, 824, 1000, 58, 14); ctx.fill();
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = Q.PALETTE[(i * 5) % Q.PALETTE.length];
        ctx.beginPath(); ctx.arc(330 + i * 32, 846 + (i % 2) * 14 + Math.sin(t * 4 + i) * 2, 7, 0, Math.PI * 2); ctx.fill();
      }

      // decorations around the track
      const trees = [[70, 110], [1530, 120], [60, 800], [1550, 820], [250, 60], [1340, 60]];
      trees.forEach(([x, y], i) => drawTree(x, y, 0.8 + (i % 2) * 0.25));
      // tyre stacks
      const tyres = [[84, 470], [1516, 470], [430, 812], [1170, 812]];
      tyres.forEach(([x, y]) => {
        ctx.fillStyle = '#0A0F1E'; ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#8B5CF6'; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
      });
    }

    function drawTree(x, y, s) {
      ctx.fillStyle = '#1B2748'; ctx.fillRect(x - 7 * s, y - 10 * s, 14 * s, 40 * s);
      ctx.fillStyle = '#0F2E3A'; ctx.beginPath(); ctx.arc(x, y - 34 * s, 30 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#123A48'; ctx.beginPath(); ctx.arc(x - 20 * s, y - 14 * s, 22 * s, 0, Math.PI * 2); ctx.arc(x + 22 * s, y - 16 * s, 22 * s, 0, Math.PI * 2); ctx.fill();
    }

    function drawTrack(t) {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // outer border & kerb
      ctx.strokeStyle = '#05070D'; ctx.lineWidth = 108; ctx.stroke(trackPath);
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 100; ctx.stroke(trackPath);
      // red kerb dashes (visible at edges)
      ctx.save();
      ctx.setLineDash([26, 26]); ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 100; ctx.stroke(trackPath);
      ctx.restore();
      // asphalt
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 86; ctx.stroke(trackPath);
      ctx.strokeStyle = '#3f4c61'; ctx.lineWidth = 70; ctx.stroke(trackPath);
      // center dashed line
      ctx.save();
      ctx.setLineDash([30, 34]); ctx.strokeStyle = 'rgba(0,240,255,.5)'; ctx.lineWidth = 4; ctx.stroke(trackPath);
      ctx.restore();

      // start / finish line at u = 0
      const sp = samplePath(0);
      ctx.save();
      ctx.translate(sp.x, sp.y); ctx.rotate(sp.ang);
      const cell = 11;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 2; c++) {
          ctx.fillStyle = ((r + c) % 2 === 0) ? '#05070D' : '#E8FAFF';
          ctx.fillRect(-cell + c * cell, -44 + r * cell, cell, cell);
        }
      }
      ctx.restore();
      // start banner
      ctx.fillStyle = 'rgba(14,20,36,.88)'; U.roundRect(ctx, sp.x - 104, sp.y - 118, 208, 40, 12); ctx.fill();
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 3; U.roundRect(ctx, sp.x - 104, sp.y - 118, 208, 40, 12); ctx.stroke();
      ctx.fillStyle = '#00F0FF'; ctx.font = '900 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('START / FINISH', sp.x, sp.y - 97);
    }

    function drawKart(p, info, l, t, i, isLeader) {
      const scale = 0.92;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.scale(scale, scale);

      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      U.roundRect(ctx, -26, -15, 54, 32, 10); ctx.fill();

      // boost flame
      const boosting = l.splash > 0.25 || l.v > 6;
      if (boosting) {
        const f = 0.7 + Math.sin(t * 30 + i) * 0.3;
        const grd = ctx.createLinearGradient(-26, 0, -62 * f, 0);
        grd.addColorStop(0, 'rgba(253,224,71,.95)'); grd.addColorStop(0.5, 'rgba(249,115,22,.85)'); grd.addColorStop(1, 'rgba(239,68,68,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.moveTo(-24, -8); ctx.lineTo(-58 * f, 0); ctx.lineTo(-24, 8); ctx.closePath(); ctx.fill();
      }

      // wheels
      ctx.fillStyle = '#111827';
      [[-17, -16], [13, -16], [-17, 11], [13, 11]].forEach(([wx, wy]) => { U.roundRect(ctx, wx, wy, 14, 7, 3); ctx.fill(); });

      // spoiler
      ctx.fillStyle = U.shade(info.color, -0.45);
      U.roundRect(ctx, -27, -15, 7, 30, 3); ctx.fill();

      // body
      const bg = ctx.createLinearGradient(0, -13, 0, 13);
      bg.addColorStop(0, U.shade(info.color, 0.45)); bg.addColorStop(1, info.color);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(-22, -11); ctx.lineTo(10, -11); ctx.lineTo(27, -5); ctx.lineTo(27, 5); ctx.lineTo(10, 11); ctx.lineTo(-22, 11);
      ctx.quadraticCurveTo(-27, 0, -22, -11); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = U.shade(info.color, -0.4); ctx.lineWidth = 2.4; ctx.stroke();
      // stripe
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(-18, -2, 36, 4);

      // driver
      ctx.fillStyle = '#fcd9b6'; ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = U.shade(info.color, 0.55); ctx.beginPath(); ctx.arc(0, 0, 8.5, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(4, 0, 3, -0.9, 0.9); ctx.fill();

      // tap spark
      if (l.splash > 0.05) {
        ctx.fillStyle = `rgba(255,255,255,${0.8 * l.splash})`;
        for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(30 + k * 7, (k % 2 ? 1 : -1) * (4 + k * 2), 2.6, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore();

      // label pill (unrotated)
      const label = U.truncate(info.name, 8);
      ctx.save();
      ctx.font = '900 16px sans-serif';
      const tw = ctx.measureText(label).width;
      const ly = p.y - 34;
      ctx.fillStyle = isLeader ? 'rgba(250,204,21,.92)' : 'rgba(8,15,35,.75)';
      U.roundRect(ctx, p.x - tw / 2 - (isLeader ? 24 : 12), ly - 14, tw + (isLeader ? 44 : 24), 28, 14); ctx.fill();
      if (isLeader) ctx.fillText('👑', p.x - tw / 2 - 12, ly + 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = isLeader ? '#1c1917' : '#fff';
      ctx.fillText(label, p.x - tw / 2 + (isLeader ? 8 : 0), ly + 1);
      ctx.restore();

      if (l.finishTime != null) {
        ctx.fillStyle = '#86efac'; ctx.font = '900 17px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('✓ ' + U.formatTime(l.finishTime), p.x, p.y - 50);
      }
    }

    function drawHud(t) {
      if (frame.status === 'countdown') {
        const n = Math.max(1, Math.ceil(frame.countdown));
        const frac = frame.countdown - Math.floor(frame.countdown);
        const scale = 1 + (1 - frac) * 0.35;
        ctx.save();
        ctx.fillStyle = 'rgba(2,6,23,.45)'; ctx.fillRect(0, 0, W, H);
        ctx.translate(W / 2, H / 2); ctx.scale(scale, scale);
        ctx.fillStyle = '#00F0FF'; ctx.font = '900 220px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 16; ctx.strokeText(String(n), 0, 0); ctx.fillText(String(n), 0, 0);
        ctx.font = '900 44px sans-serif'; ctx.fillStyle = '#fff';
        ctx.strokeText('🏎️ 카트 레이스 — 준비!', 0, 190); ctx.fillText('🏎️ 카트 레이스 — 준비!', 0, 190);
        ctx.restore();
        if (prevCountSec !== n) { prevCountSec = n; Q.sfx.tick(); }
      } else if (frame.status === 'racing' && frame.elapsed < 950) {
        ctx.save(); ctx.globalAlpha = 1 - frame.elapsed / 950;
        ctx.fillStyle = '#34D399'; ctx.font = '900 230px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#052e16'; ctx.lineWidth = 18;
        ctx.strokeText('GO!', W / 2, H / 2); ctx.fillText('GO!', W / 2, H / 2);
        ctx.restore();
      }

      ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, 24, 20, 340, 52, 26); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('🏎️ 팀 카트 레이스', 46, 47);

      if (frame.status === 'racing' || frame.status === 'finished') {
        ctx.fillStyle = 'rgba(8,15,35,.78)'; U.roundRect(ctx, W / 2 - 200, 16, 400, 52, 26); ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,.4)'; ctx.lineWidth = 2; U.roundRect(ctx, W / 2 - 200, 16, 400, 52, 26); ctx.stroke();
        ctx.fillStyle = '#7DF3FF'; ctx.font = '900 29px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`⏱ ${(frame.elapsed / 1000).toFixed(2)}초 · ${frame.laps}랩`, W / 2, 43);

        // leaderboard top-right (캐시된 순위 사용 — 매 프레임 정렬 제거)
        const ranked = standings.slice(0, 5).map((id) => ({ r: infoById.get(id) || { name: '?', color: '#94a3b8' }, l: live.get(id) || { dist: 0 } }));
        ctx.save();
        const lw = 320, lx = W - lw - 20, ly0 = 16;
        ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, lx, ly0, lw, 42 + ranked.length * 32, 14); ctx.fill();
        ctx.fillStyle = '#cbd5e1'; ctx.font = '900 17px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('🏆 실시간 순위', lx + 16, ly0 + 23);
        ranked.forEach((x, i) => {
          const yy = ly0 + 54 + i * 32;
          ctx.fillStyle = i === 0 ? '#fde047' : '#94a3b8'; ctx.font = '900 18px sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(String(i + 1), lx + 16, yy);
          ctx.fillStyle = x.r.color; ctx.beginPath(); ctx.arc(lx + 38, yy, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = '800 18px sans-serif';
          ctx.fillText(U.truncate(x.r.name, 9), lx + 52, yy);
          ctx.textAlign = 'right'; ctx.fillStyle = x.l.finishTime != null ? '#86efac' : '#93c5fd';
          const total = frame.laps * 100;
          ctx.fillText(x.l.finishTime != null ? U.formatTime(x.l.finishTime) : `L${Math.min(frame.laps, Math.floor((x.l.dist || 0) / 100) + 1)} · ${Math.round((x.l.dist || 0) / total * 100)}%`, lx + lw - 16, yy);
        });
        ctx.restore();
        if (restCount > 0) {
          ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, lx, ly0 + 42 + ranked.length * 32 + 6, lw, 30, 10); ctx.fill();
          ctx.fillStyle = '#cbd5e1'; ctx.font = '800 14px sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(`총 ${order.length}대 중 상위 ${DISPLAY_MAX}대 표시`, lx + 14, ly0 + 42 + ranked.length * 32 + 22);
        }
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      drawField(time);
      drawTrack(time);

      // karts — 1,000명일 때는 displayIds(상위 32대)만 그림. order.indexOf(O(N²)) 제거.
      const total = frame.laps * 100;
      const leaderId = standings.length ? standings[0] : null;
      const drawList = displayIds.length ? displayIds : order.map((r) => r.id);
      for (let i = drawList.length - 1; i >= 0; i--) {
        const id = drawList[i];
        if (id === leaderId) continue;
        const info = infoById.get(id);
        const l = live.get(id); if (!info || !l) continue;
        l.splash = Math.max(0, l.splash - dt * 2.2);
        const p = samplePath(l.dist / total);
        drawKart(p, info, l, time, i, false);
      }
      if (leaderId) {
        const lr = infoById.get(leaderId);
        const l = live.get(leaderId);
        if (lr && l) {
          l.splash = Math.max(0, l.splash - dt * 2.2);
          drawKart(samplePath(l.dist / total), lr, l, time, 0, l.finishTime == null);
        }
      }

      if (frame.status !== 'ready') drawHud(time);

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
      event(name) { if (name === 'kart:finish') Q.sfx.win(); },
      destroy() { cancelAnimationFrame(raf); sc.destroy(); ui.remove(); }
    };
  };
})();
