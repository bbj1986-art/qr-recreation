/* 🚣 조정 광클 배틀 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.rowing = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let live = new Map();       // id -> {progress, v, finishTime, taps, prevV, splash}
    let order = [];             // racer info list (snapshot order)
    let infoById = new Map();   // id -> racer info (O(1) lookup)
    let orderIndex = new Map(); // id -> lane index (O(1))
    let standings = [];         // racer ids sorted by current standing
    let displayIds = [];        // lanes actually drawn when > DISPLAY_MAX
    let displayAt = 0;
    let displayDirty = true;
    let frame = { status: 'ready', countdown: 0, elapsed: 0, zoom: false };
    let prevStatus = 'ready';
    let zoomT = 0;
    let confetti = [];
    let podiumShown = false;
    let raf = null, lastTs = 0, time = 0;
    const DISPLAY_MAX = 32;     // 1,000명일 때 무대에는 상위 32척만 그린다
    let restCount = 0;

    const RIVER_TOP = 186, RIVER_BOT = 888, X0 = 96, X1 = 1516;
    const FLAG_COLORS = ['#00F0FF', '#8B5CF6', '#A855F7', '#22D3EE', '#F472B6', '#FFB800', '#34D399', '#60A5FA'];

    /* ── data ── */
    function syncRacers(snap) {
      order = (snap && snap.racers) ? snap.racers.map((r) => ({ ...r })) : [];
      const ids = new Set(order.map((r) => r.id));
      for (const id of [...live.keys()]) if (!ids.has(id)) live.delete(id);
      for (const r of order) if (!live.has(r.id)) live.set(r.id, { progress: 0, v: 0, finishTime: null, taps: 0, prevV: 0, splash: 0 });
      rebuildIndex();
    }

    function rebuildIndex() {
      infoById = new Map();
      orderIndex = new Map();
      for (let i = 0; i < order.length; i++) {
        infoById.set(order[i].id, order[i]);
        orderIndex.set(order[i].id, i);
      }
      displayAt = 0; displayDirty = true;
    }

    function refreshStandings() {
      standings = order.map((r) => r.id).sort((a, b) => {
        const la = live.get(a) || {}, lb = live.get(b) || {};
        const fa = la.finishTime, fb = lb.finishTime;
        if (fa != null || fb != null) return (fa == null ? 1 : fb == null ? -1 : fa - fb);
        return (lb.progress || 0) - (la.progress || 0);
      });
      // 1,000명일 때는 상위 32척만 그리되, 1.2초마다 표시 집합 갱신 (레인 점프 완화)
      if (standings.length <= DISPLAY_MAX) {
        if (displayIds.length !== standings.length || displayDirty) { displayIds = standings.slice(); displayDirty = false; }
        restCount = 0;
      } else {
        restCount = standings.length - DISPLAY_MAX;
        if (displayDirty || time - displayAt >= 1.2) {
          displayAt = time; displayDirty = false;
          displayIds = standings.slice(0, DISPLAY_MAX);
        }
      }
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'rowing') return;
      const sig = (g.racers || []).map((r) => r.id).join(',');
      if (sig !== order.map((r) => r.id).join(',')) {
        syncRacers(g);
        live.forEach((l) => { l.progress = 0; l.v = 0; l.finishTime = null; l.taps = 0; l.prevV = 0; l.splash = 0; });
      } else {
        order = (g.racers || []).map((r) => ({ ...r }));
        rebuildIndex();
      }
      frame.status = g.status;
      frame.countdown = g.countdown;
      frame.elapsed = g.elapsed;
      frame.zoom = g.zoom;
      if (g.status === 'countdown' || g.status === 'ready') {
        live.forEach((l) => { l.progress = 0; l.v = 0; l.finishTime = null; l.taps = 0; l.prevV = 0; l.splash = 0; });
        zoomT = 0;
        standings = []; displayIds = []; displayDirty = true;
      }
      if (s.phase === 'finished' && g.results) showPodium(g.results);
      else hidePodium();
      if (s.phase !== 'lobby') hideIdle();
      if (s.phase === 'lobby' && g.status === 'ready') showIdle();
    }

    function showIdle() {
      if (ui.querySelector('[data-podium]')) return;
      if (ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('rowing')}</div>
        <div class="sti-name">조정 광클 배틀</div>
        <div class="sti-desc">관객은 /play 화면을 두드려 배를 젓습니다 · 100m 선착순!</div>
        <div class="sti-hint">▶ 시작을 누르면 3초 카운트다운 후 출발</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function showPodium(results) {
      if (podiumShown) return;
      podiumShown = true;
      hideIdle();
      const diffLabel = (state.settings && Q.DIFFICULTIES.find((d) => d.id === state.settings.difficulty) || {}).label || '';
      const top = results.slice(0, 3).map((r) => ({
        rank: r.rank, name: r.name, color: r.color,
        detail: r.finishTime != null ? U.formatTime(r.finishTime) : '미완주'
      }));
      ui.innerHTML = U.podiumHtml({
        title: '조정 레이스 결과',
        subtitle: `100m · ${state.settings.teamMode ? '단체전' : '개인전'} · 난이도 ${diffLabel}`,
        top, fullLabel: '전체 순위 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = () => openFullRanking(results);
      spawnConfetti();
      Q.sfx.win();
    }
    function hidePodium() {
      if (!podiumShown) return;
      podiumShown = false;
      const p = ui.querySelector('[data-podium]');
      if (p) p.remove();
    }

    function openFullRanking(results) {
      const medal = (r) => String(r);
      const rows = results.map((r) =>
        `<tr class="${r.rank <= 3 ? 'top' : ''}"><td class="r-rank">${medal(r.rank)}</td>` +
        `<td><span class="r-color" style="background:${U.escapeHtml(r.color)}"></span>${U.escapeHtml(r.name)}${r.isSim ? ' <span class="tag-sim">연습</span>' : ''}${r.isTeam ? ' <small>(팀)</small>' : ''}${r.isBot ? ' <small>(AI)</small>' : ''}</td>` +
        `<td>${r.finishTime != null ? U.formatTime(r.finishTime) : `미완주 (${r.progress}m)`}</td>` +
        `<td class="r-num">${r.taps}회</td></tr>`
      ).join('');
      host.showRankModal('조정 레이스 전체 순위',
        `<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th>기록</th><th style="text-align:right">광클 수</th></tr></thead><tbody>${rows}</tbody></table>`);
    }

    function onTick(f) {
      if (!f || f.t !== 'rowing') return;
      frame.status = f.status; frame.countdown = f.countdown; frame.elapsed = f.elapsed; frame.zoom = !!f.zoom;
      if (f.status === 'racing' && prevStatus === 'countdown') { Q.sfx.go(); }
      prevStatus = f.status;
      if (Array.isArray(f.racers)) {
        for (const row of f.racers) {
          const [id, p, v, ft, taps] = row;
          const l = live.get(id);
          if (!l) continue;
          if (v > l.prevV + 0.18) l.splash = 1;
          l.prevV = v;
          l.progress = p; l.v = v; l.finishTime = ft; l.taps = taps;
        }
        if (order.length) refreshStandings();
      }
    }

    function onEvent(name) {
      if (name === 'rowing:finish') Q.sfx.win();
    }

    /* ── particles ── */
    function spawnConfetti() {
      confetti = [];
      for (let i = 0; i < 190; i++) {
        confetti.push({
          x: Math.random() * W, y: -30 - Math.random() * H * 0.7,
          vx: (Math.random() - 0.5) * 90, vy: 140 + Math.random() * 200,
          rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 8,
          w: 10 + Math.random() * 12, h: 6 + Math.random() * 8,
          color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)]
        });
      }
    }

    /* ── drawing ── */
    function drawBackground(t) {
      // sky
      let sky = ctx.createLinearGradient(0, 0, 0, RIVER_TOP + 40);
      sky.addColorStop(0, '#05070D'); sky.addColorStop(0.6, '#0B1030'); sky.addColorStop(1, '#1B1046');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, RIVER_TOP + 40);
      // sun
      const sunX = 1400, sunY = 78;
      const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 130);
      glow.addColorStop(0, 'rgba(0,240,255,.65)'); glow.addColorStop(0.35, 'rgba(139,92,246,.35)'); glow.addColorStop(1, 'rgba(139,92,246,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sunX, sunY, 150, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7DF3FF'; ctx.beginPath(); ctx.arc(sunX, sunY, 38, 0, Math.PI * 2); ctx.fill();
      // clouds
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 470 + t * (10 + i * 3) + 120) % (W + 400)) - 200;
        const cy = 44 + i * 26;
        ctx.fillStyle = 'rgba(139,92,246,.14)';
        ctx.beginPath();
        ctx.arc(cx, cy, 28, 0, Math.PI * 2); ctx.arc(cx + 32, cy - 10, 34, 0, Math.PI * 2); ctx.arc(cx + 68, cy, 26, 0, Math.PI * 2); ctx.arc(cx + 34, cy + 8, 28, 0, Math.PI * 2);
        ctx.fill();
      }
      // far hills / forest
      ctx.fillStyle = '#0D1530';
      ctx.beginPath(); ctx.moveTo(0, RIVER_TOP + 10);
      for (let x = 0; x <= W; x += 40) {
        const y = RIVER_TOP - 26 - Math.sin(x * 0.006) * 22 - Math.sin(x * 0.017 + 1.3) * 12;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, RIVER_TOP + 30); ctx.lineTo(0, RIVER_TOP + 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#131F45';
      ctx.beginPath(); ctx.moveTo(0, RIVER_TOP + 20);
      for (let x = 0; x <= W; x += 30) {
        const y = RIVER_TOP - 8 - Math.sin(x * 0.011 + 2.1) * 15 - Math.sin(x * 0.031) * 8;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, RIVER_TOP + 40); ctx.lineTo(0, RIVER_TOP + 40); ctx.closePath(); ctx.fill();

      // pennant strings across the sky (축제 현수막)
      for (let s = 0; s < 2; s++) {
        const y0 = 58 + s * 58, sag = 46 + s * 18;
        const xa = -40, xb = W + 40;
        ctx.strokeStyle = 'rgba(0,240,255,.35)'; ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(xa, y0);
        ctx.quadraticCurveTo(W / 2, y0 + sag * 2, xb, y0);
        ctx.stroke();
        const n = 26;
        for (let i = 0; i < n; i++) {
          const u = (i + 0.5) / n;
          const x = U.lerp(xa, xb, u);
          const y = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * (y0 + sag * 2) + u * u * y0;
          const sway = Math.sin(t * 2.2 + i * 0.9 + s) * 4;
          ctx.fillStyle = FLAG_COLORS[(i + s * 3) % FLAG_COLORS.length];
          ctx.beginPath();
          ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.lineTo(x + sway, y + 30); ctx.closePath(); ctx.fill();
        }
      }
      // poles
      ctx.fillStyle = '#1B2748';
      [36, W - 36].forEach((x) => ctx.fillRect(x - 5, 30, 10, RIVER_TOP + 10));

      // river base
      const water = ctx.createLinearGradient(0, RIVER_TOP, 0, H);
      water.addColorStop(0, '#083246'); water.addColorStop(0.35, '#051B33'); water.addColorStop(1, '#03070F');
      ctx.fillStyle = water; ctx.fillRect(0, RIVER_TOP, W, H - RIVER_TOP);

      // waves
      ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(0,240,255,.16)';
      for (let row = 0; row < 15; row++) {
        const y = RIVER_TOP + 30 + row * 50;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 28) {
          const yy = y + Math.sin(x * 0.018 + t * 1.6 + row * 1.1) * 4.5;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      // sparkle
      for (let i = 0; i < 26; i++) {
        const sx = (i * 137.5 + t * 14) % W;
        const sy = RIVER_TOP + 24 + ((i * 53) % (H - RIVER_TOP - 40));
        const a = (Math.sin(t * 3 + i) + 1) / 2;
        ctx.fillStyle = `rgba(0,240,255,${0.1 + a * 0.3})`;
        ctx.beginPath(); ctx.arc(sx, sy, 2 + a * 1.5, 0, Math.PI * 2); ctx.fill();
      }
      // bank strip
      ctx.fillStyle = 'rgba(0,240,255,.65)'; ctx.fillRect(0, RIVER_TOP - 3, W, 5);
      ctx.fillStyle = 'rgba(139,92,246,.4)'; ctx.fillRect(0, H - 16, W, 2);
      ctx.fillStyle = '#070C1A'; ctx.fillRect(0, H - 14, W, 14);
    }

    function drawView(view, alpha, t) {
      ctx.save();
      ctx.globalAlpha = alpha;
      const lanes = view.laneIds;
      if (!lanes.length) { ctx.restore(); return; }
      const n = lanes.length;
      const laneH = (RIVER_BOT - RIVER_TOP) / n;
      const mapX = (m) => X0 + (m - view.xMin) / (view.xMax - view.xMin) * (X1 - X0);

      // lane water tint
      for (let i = 0; i < n; i++) {
        const y = RIVER_TOP + i * laneH;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(0,240,255,.045)' : 'rgba(139,92,246,.05)';
        ctx.fillRect(X0 - 40, y, (X1 - X0) + 80, laneH);
      }
      // lane lines
      if (laneH >= 9) {
        ctx.strokeStyle = 'rgba(0,240,255,.22)'; ctx.lineWidth = Math.max(1.2, laneH * 0.02);
        ctx.setLineDash([14, 12]);
        for (let i = 1; i < n; i++) {
          const y = RIVER_TOP + i * laneH;
          ctx.beginPath(); ctx.moveTo(X0 - 40, y); ctx.lineTo(X1 + 40, y); ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      // distance markers & buoys
      const mStart = Math.max(0, Math.floor(view.xMin / 10) * 10);
      for (let m = mStart; m <= 100; m += 10) {
        const x = mapX(m);
        if (x < X0 - 30 || x > X1 + 30) continue;
        // buoy (top & bottom)
        [RIVER_TOP + 12, RIVER_BOT - 12].forEach((by) => {
          const bob = Math.sin(t * 2.4 + m) * 2;
          ctx.fillStyle = '#00F0FF'; ctx.beginPath(); ctx.arc(x, by + bob, 8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#05070D'; ctx.beginPath(); ctx.arc(x, by + bob, 4, 0, Math.PI * 2); ctx.fill();
        });
        if (m > 0 && m < 100) {
          ctx.fillStyle = 'rgba(125,243,255,.5)';
          ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.fillText(m + 'm', x, RIVER_TOP + 22);
        }
      }
      // start dock & line
      if (view.xMin <= 3) {
        const sx = mapX(0);
        ctx.strokeStyle = 'rgba(0,240,255,.85)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(sx, RIVER_TOP); ctx.lineTo(sx, RIVER_BOT); ctx.stroke();
        ctx.fillStyle = '#0F2A44';
        ctx.fillRect(sx - 34, RIVER_TOP + laneH * 0.3, 26, laneH * 0.4 * Math.min(1, n));
      }
      // finish line (checkered)
      if (view.xMax >= 95) {
        const fx = mapX(100);
        const cell = Math.max(8, Math.min(18, laneH / 3));
        const cols = 2;
        for (let yy = RIVER_TOP; yy < RIVER_BOT; yy += cell) {
          for (let c = 0; c < cols; c++) {
            const rowIdx = Math.round((yy - RIVER_TOP) / cell);
            ctx.fillStyle = ((rowIdx + c) % 2 === 0) ? '#05070D' : '#E8FAFF';
            ctx.fillRect(fx + (c - cols / 2) * cell, yy, cell, Math.min(cell, RIVER_BOT - yy));
          }
        }
        // FINISH sign
        ctx.save();
        ctx.translate(fx, RIVER_TOP - 28);
        ctx.fillStyle = '#0f172a'; U.roundRect(ctx, -84, -30, 168, 40, 10); ctx.fill();
        ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 3; U.roundRect(ctx, -84, -30, 168, 40, 10); ctx.stroke();
        ctx.fillStyle = '#00F0FF'; ctx.font = '900 24px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('FINISH', 0, -9);
        ctx.restore();
      }

      // boats (bottom lanes first so top lanes overlap correctly)
      for (let i = n - 1; i >= 0; i--) {
        const id = lanes[i];
        const info = infoById.get(id);
        const l = live.get(id);
        if (!info || !l) continue;
        const y = RIVER_TOP + i * laneH + laneH / 2;
        const x = mapX(l.progress);
        const scale = U.clamp(laneH / 96, 0.34, 1.7);
        // splash decay
        l.splash = Math.max(0, l.splash - 0.03);
        drawBoat(x, y, scale, info, l, t, i);

        // labels
        if (laneH >= 34 && scale > 0.55) {
          const finished = l.finishTime != null;
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          const label = info.name;
          ctx.font = `900 ${Math.min(26, 14 + 10 * scale)}px sans-serif`;
          const tw = ctx.measureText(label).width;
          const ly = y - 30 * scale - 8;
          ctx.fillStyle = 'rgba(6,10,22,.82)';
          U.roundRect(ctx, x - tw / 2 - 12, ly - 26, tw + 24, 30, 10); ctx.fill();
          ctx.fillStyle = info.color; ctx.beginPath(); ctx.arc(x - tw / 2 - 2, ly - 11, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(label, x + 4, ly - 1);
          if (finished) {
            ctx.fillStyle = '#7DF3FF'; ctx.font = '900 22px sans-serif';
            ctx.fillText('✓ ' + U.formatTime(l.finishTime), x, ly - 34);
          }
        } else if (laneH >= 20) {
          // compact label at the lane left
          const label = U.truncate(info.name, 7);
          ctx.font = '800 15px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          const ly = RIVER_TOP + i * laneH + laneH / 2;
          ctx.fillStyle = 'rgba(6,10,22,.72)'; U.roundRect(ctx, 8, ly - 12, 86, 24, 7); ctx.fill();
          ctx.fillStyle = info.color; ctx.beginPath(); ctx.arc(19, ly, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(label, 28, ly + 1);
        }

        // zoom rank badge at lane left
        if (view.zoom && laneH >= 60) {
          ctx.fillStyle = 'rgba(6,10,22,.82)'; ctx.beginPath(); ctx.arc(46, y, 22, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#00F0FF'; ctx.font = '900 24px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(view.rankOf ? view.rankOf[id] : i + 1), 46, y + 1);
        }
      }
      ctx.restore();
    }

    function drawBoat(x, y, s, info, l, t, idx) {
      const L = 136 * s, hh = 18 * s;
      const speedFrac = U.clamp(l.v / 3.5, 0, 1.2);

      // wake / ripple
      if (speedFrac > 0.06) {
        ctx.save();
        ctx.strokeStyle = `rgba(0,240,255,${0.2 + speedFrac * 0.4})`;
        ctx.lineWidth = Math.max(1.2, 2.4 * s);
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          const back = x - L / 2 - 8 * s - k * 16 * s;
          ctx.moveTo(back, y - hh * 0.55 - k * 2 * s);
          ctx.quadraticCurveTo(back - 14 * s, y, back, y + hh * 0.55 + k * 2 * s);
          ctx.stroke();
        }
        ctx.restore();
      }

      // splash droplets when tapping
      if (l.splash > 0.05) {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * l.splash})`;
        for (let k = 0; k < 5; k++) {
          const a = -0.9 + k * 0.45;
          const r = (1 - l.splash) * 30 * s + 8 * s;
          ctx.beginPath(); ctx.arc(x + L / 2 - 4 * s + Math.cos(a) * r, y + Math.sin(a) * r * 0.9, 3.2 * s, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (s < 0.46) {
        // simplified boat for many lanes
        ctx.fillStyle = info.color; U.roundRect(ctx, x - L / 2, y - hh / 2, L, hh, hh / 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath(); ctx.moveTo(x + L / 2 - 4 * s, y); ctx.lineTo(x + L / 2 + 10 * s, y - hh); ctx.lineTo(x + L / 2 + 10 * s, y + hh); ctx.closePath(); ctx.fill();
        return;
      }

      // flag pole at stern
      const poleX = x - L / 2 + 16 * s;
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = Math.max(1.5, 3 * s);
      ctx.beginPath(); ctx.moveTo(poleX, y - hh * 0.4); ctx.lineTo(poleX, y - hh * 0.4 - 46 * s); ctx.stroke();
      const flagWave = Math.sin(t * 6 + idx) * 4 * s;
      ctx.fillStyle = info.color;
      ctx.beginPath();
      ctx.moveTo(poleX, y - hh * 0.4 - 46 * s);
      ctx.lineTo(poleX + 38 * s + flagWave, y - hh * 0.4 - 36 * s);
      ctx.lineTo(poleX, y - hh * 0.4 - 24 * s);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.stroke();
      if (s >= 0.7) {
        ctx.fillStyle = '#fff'; ctx.font = `900 ${13 * s}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(info.isTeam ? (info.team + '팀') : U.truncate(info.name, 3), poleX + 14 * s, y - hh * 0.4 - 35 * s);
      }

      // oars (behind hull)
      const stroke = Math.sin(t * (5 + l.v * 1.6) + idx * 1.7);
      for (const side of [-1, 1]) {
        for (let r = 0; r < 2; r++) {
          const ox = x - L * 0.16 + r * L * 0.28;
          const ang = side * (0.95 + stroke * 0.5 * (r === 0 ? 1 : 0.9));
          ctx.save();
          ctx.translate(ox, y - hh * 0.15);
          ctx.rotate(ang);
          ctx.strokeStyle = '#7c4a21'; ctx.lineWidth = Math.max(1.6, 3.4 * s);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -34 * s); ctx.stroke();
          ctx.fillStyle = info.isTeam ? '#fde047' : '#f59e0b';
          ctx.beginPath(); ctx.ellipse(0, -38 * s, 7 * s, 11 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // hull
      const hullGrad = ctx.createLinearGradient(0, y - hh / 2, 0, y + hh / 2);
      hullGrad.addColorStop(0, U.shade(info.color, 0.35)); hullGrad.addColorStop(1, info.color);
      ctx.fillStyle = hullGrad;
      ctx.beginPath();
      ctx.moveTo(x - L / 2, y);
      ctx.quadraticCurveTo(x - L / 2 + 16 * s, y - hh / 2, x - L / 2 + 36 * s, y - hh / 2);
      ctx.lineTo(x + L / 2 - 40 * s, y - hh / 2);
      ctx.quadraticCurveTo(x + L / 2 - 10 * s, y - hh / 2, x + L / 2 + 8 * s, y);
      ctx.quadraticCurveTo(x + L / 2 - 10 * s, y + hh / 2, x + L / 2 - 40 * s, y + hh / 2);
      ctx.lineTo(x - L / 2 + 36 * s, y + hh / 2);
      ctx.quadraticCurveTo(x - L / 2 + 16 * s, y + hh / 2, x - L / 2, y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = U.shade(info.color, -0.35); ctx.lineWidth = Math.max(1.2, 2.2 * s); ctx.stroke();
      // deck stripe
      ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = Math.max(1, 2 * s);
      ctx.beginPath(); ctx.moveTo(x - L / 2 + 22 * s, y); ctx.lineTo(x + L / 2 - 16 * s, y); ctx.stroke();

      // rowers
      for (let r = 0; r < 2; r++) {
        const rx = x - L * 0.16 + r * L * 0.28;
        const ry = y - hh * 0.42 - Math.sin(t * (5 + l.v * 1.6) + idx * 1.7 + r) * 1.5 * s;
        ctx.fillStyle = U.shade(info.color, -0.25);
        ctx.beginPath(); ctx.ellipse(rx, ry, 7 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fcd9b6';
        ctx.beginPath(); ctx.arc(rx, ry - 10 * s, 5.4 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(rx, ry - 12 * s, 5.4 * s, Math.PI, Math.PI * 2); ctx.fill();
      }
    }

    function drawHud(t) {
      if (frame.status === 'countdown') {
        const n = Math.max(1, Math.ceil(frame.countdown));
        const frac = frame.countdown - Math.floor(frame.countdown);
        const scale = 1 + (1 - frac) * 0.35;
        ctx.save();
        ctx.fillStyle = 'rgba(3,5,12,.62)'; ctx.fillRect(0, 0, W, H);
        ctx.translate(W / 2, H / 2);
        ctx.scale(scale, scale);
        ctx.fillStyle = '#00F0FF'; ctx.font = '900 220px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#05070D'; ctx.lineWidth = 16; ctx.strokeText(String(n), 0, 0); ctx.fillText(String(n), 0, 0);
        ctx.font = '900 44px sans-serif'; ctx.fillStyle = '#fff';
        ctx.strokeText('조정 광클 배틀 — 준비!', 0, 190); ctx.fillText('조정 광클 배틀 — 준비!', 0, 190);
        ctx.restore();
        if (prevCountSec !== n) { prevCountSec = n; Q.sfx.tick(); }
      } else if (frame.status === 'racing' && frame.elapsed < 950) {
        const a = 1 - frame.elapsed / 950;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = '#34D399'; ctx.font = '900 230px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#03130D'; ctx.lineWidth = 18;
        ctx.strokeText('GO!', W / 2, H / 2); ctx.fillText('GO!', W / 2, H / 2);
        ctx.restore();
      }

      if (frame.status === 'racing' || frame.status === 'finished') {
        // top-center timer pill
        ctx.save();
        ctx.fillStyle = 'rgba(14,20,36,.88)';
        U.roundRect(ctx, W / 2 - 190, 16, 380, 52, 26); ctx.fill();
        ctx.strokeStyle = 'rgba(0,240,255,.45)'; ctx.lineWidth = 2; U.roundRect(ctx, W / 2 - 190, 16, 380, 52, 26); ctx.stroke();
        ctx.fillStyle = '#7DF3FF'; ctx.font = '900 30px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`${(frame.elapsed / 1000).toFixed(2)}초 · 100m`, W / 2, 43);
        ctx.restore();

        if (frame.zoom) {
          ctx.save();
          ctx.fillStyle = 'rgba(139,92,246,.92)';
          U.roundRect(ctx, W / 2 - 130, 76, 260, 38, 19); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = '900 21px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const dots = '.'.repeat(1 + (Math.floor(t * 2.5) % 3));
          ctx.fillText(`TOP 5 줌인 카메라${dots}`, W / 2, 96);
          ctx.restore();
        }

        // live leaderboard (top-left)
        const ranked = standings.slice(0, 5).map((id) => ({ r: infoById.get(id) || { name: '?', color: '#94a3b8' }, l: live.get(id) || { progress: 0, finishTime: null } }));
        ctx.save();
        ctx.fillStyle = 'rgba(14,20,36,.86)';
        U.roundRect(ctx, 16, 16, 286, 44 + ranked.length * 32, 14); ctx.fill();
        ctx.strokeStyle = 'rgba(0,240,255,.32)'; ctx.lineWidth = 1.5; U.roundRect(ctx, 16, 16, 286, 44 + ranked.length * 32, 14); ctx.stroke();
        ctx.fillStyle = '#7DF3FF'; ctx.font = '900 17px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText('실시간 순위', 30, 38);
        ranked.forEach((x, i) => {
          const yy = 68 + i * 32;
          ctx.fillStyle = i === 0 ? '#00F0FF' : '#94A3B8'; ctx.font = '900 18px sans-serif';
          ctx.fillText(String(i + 1), 32, yy);
          ctx.fillStyle = x.r.color; ctx.beginPath(); ctx.arc(56, yy, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = '800 18px sans-serif';
          ctx.fillText(U.truncate(x.r.name, 10), 70, yy);
          ctx.textAlign = 'right'; ctx.fillStyle = x.l.finishTime != null ? '#34D399' : '#7DF3FF';
          ctx.fillText(x.l.finishTime != null ? U.formatTime(x.l.finishTime) : x.l.progress.toFixed(1) + 'm', 292, yy);
          ctx.textAlign = 'left';
        });
        ctx.restore();
        if (restCount > 0) {
          ctx.save();
          ctx.fillStyle = 'rgba(14,20,36,.86)'; U.roundRect(ctx, 16, 76 + ranked.length * 32 + 8, 286, 34, 10); ctx.fill();
          ctx.fillStyle = '#94A3B8'; ctx.font = '800 15px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(`총 ${order.length}척 중 상위 ${DISPLAY_MAX}척 표시`, 28, 76 + ranked.length * 32 + 25);
          ctx.restore();
        }
      }
    }
    let prevCountSec = -1;

    function drawConfetti(dt) {
      if (!confetti.length) return;
      for (const p of confetti) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y > H + 30) { p.y = -20; p.x = Math.random() * W; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
    }

    /* ── frame loop ── */
    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      const target = frame.zoom && frame.status === 'racing' ? 1 : (frame.status === 'finished' ? 1 : 0);
      zoomT += (target - zoomT) * Math.min(1, dt * 3.5);
      if (zoomT < 0.001) zoomT = 0;

      drawBackground(time);

      // overview — 1,000명일 때는 displayIds(상위 32척)만 그림
      if (zoomT < 0.999) {
        drawView({ xMin: -5, xMax: 106, laneIds: displayIds, zoom: false }, 1 - zoomT, time);
      }
      // zoom view: TOP 5
      if (zoomT > 0.001 && standings.length > 0) {
        const rankOf = {}; standings.forEach((id, i) => { if (i < 5) rankOf[id] = i + 1; });
        const top5 = standings.slice(0, 5).slice().sort((a, b) => (orderIndex.get(a) || 0) - (orderIndex.get(b) || 0));
        const leader = Math.max(...top5.map((id) => (live.get(id) || {}).progress || 0));
        const span = 58;
        let xMin = U.clamp(leader - 36, -4, 104 - span);
        drawView({ xMin, xMax: xMin + span, laneIds: top5, zoom: true, rankOf }, zoomT, time);
      }

      if (frame.status !== 'ready') drawHud(time);
      drawConfetti(dt);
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
