/* 🎳 볼링 — host stage renderer (canvas) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.bowling = function (el, host) {
    const sc = U.makeStageCanvas(el);
    const ctx = sc.ctx, W = sc.W, H = sc.H;
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null;
    let scores = new Map();   // playerId -> {id, name, color, rolls:[], total}
    let orderIds = [];
    let anim = null;          // {t, d, ball:{x0,y0,x1,y1,curve}, knocked:[{idx, row, col, vx, vy, rot, vr, landed}], standing, landed:false, phase}
    let pending = [];
    let standing = new Set();
    let podiumShown = false, resultsShown = null;
    let raf = null, lastTs = 0, time = 0;

    const CX = 628, LANE_BOT = 862, PINS_Y = 236, SX = 54, SY = 30, ROLL_DUR = 1.05;

    function pinPos(idx) {
      // rows: 0:[0] 1:[1,2] 2:[3,4,5] 3:[6,7,8,9]
      let row = 0, col = 0, n = 0;
      if (idx === 0) { row = 0; col = 0; }
      else if (idx <= 2) { row = 1; col = idx - 1; }
      else if (idx <= 5) { row = 2; col = idx - 3; }
      else { row = 3; col = idx - 6; }
      return { x: CX + (col - row / 2) * SX, y: PINS_Y + row * SY, row: row, col: col, scale: 1 - row * 0.07 };
    }

    function showIdle() {
      if (podiumShown || ui.querySelector('.stage-title-idle')) return;
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('bowling')}</div>
        <div class="sti-name">볼링</div>
        <div class="sti-desc">참가자 전원이 한 프레임(2번의 투구)을 굴립니다 · 스트라이크를 노려라!</div>
        <div class="sti-hint">▶ 시작을 누르면 투구가 시작됩니다</div>
      </div>`;
    }
    function hideIdle() { const x = ui.querySelector('.stage-title-idle'); if (x) x.remove(); }

    function showPodium(results) {
      if (podiumShown) return;
      podiumShown = true; hideIdle();
      const top = results.slice(0, 3).map((r) => ({ rank: r.rank, name: r.name, color: r.color, detail: `${r.score}핀${r.strike ? ' · STRIKE!' : r.spare ? ' · SPARE!' : ''}` }));
      ui.innerHTML = U.podiumHtml({
        title: '볼링 결과',
        subtitle: '한 프레임 승부! 가장 많은 핀을 쓰러뜨린 선수는?',
        top, fullLabel: '전체 점수판 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = () => {
        const medal = (r) => String(r);
        const rows = results.map((r) => `<tr class="${r.rank <= 3 ? 'top' : ''}"><td class="r-rank">${medal(r.rank)}</td><td><span class="r-color" style="background:${U.escapeHtml(r.color)}"></span>${U.escapeHtml(r.name)}${r.isSim ? ' <span class="tag-sim">연습</span>' : ''}${r.isTeam ? ' <small>(팀)</small>' : ''}${r.isBot ? ' <small>(AI)</small>' : ''}</td><td>${r.rolls.join(' + ')}</td><td class="r-num">${r.score}핀${r.strike ? ' 🔥STRIKE' : r.spare ? ' ✨SPARE' : ''}</td></tr>`).join('');
        host.showRankModal('볼링 전체 점수판', `<table class="rank-table"><thead><tr><th>순위</th><th>선수</th><th>투구</th><th style="text-align:right">합계</th></tr></thead><tbody>${rows}</tbody></table>`);
      };
      confetti();
      Q.sfx.win();
    }
    let confettiParts = [];
    function confetti() {
      confettiParts = [];
      for (let i = 0; i < 160; i++) confettiParts.push({ x: Math.random() * W, y: -30 - Math.random() * 400, vx: (Math.random() - .5) * 90, vy: 140 + Math.random() * 200, rot: Math.random() * 6, vr: (Math.random() - .5) * 8, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8, color: Q.PALETTE[Math.floor(Math.random() * Q.PALETTE.length)] });
    }
    function hidePodium() {
      if (!podiumShown) return;
      podiumShown = false;
      const p = ui.querySelector('[data-podium]');
      if (p) p.remove();
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'bowling') return;
      if (Array.isArray(g.players) && g.players.length !== orderIds.length) {
        orderIds = g.players.map((p) => p.id);
      }
      if (g.status === 'ready') {
        scores = new Map(); anim = null; pending = []; podiumShown = false;
        if (ui) ui.innerHTML = '';
      }
      if (s.phase === 'finished' && g.results) {
        resultsShown = g.results;
        showPodium(g.results);
      } else hidePodium();
      if (s.phase !== 'lobby') hideIdle();
      if (s.phase === 'lobby' && g.status === 'ready') showIdle();
    }

    function onEvent(name, data) {
      if (name === 'bowling:start' && data) {
        scores = new Map();
        confettiParts = [];
        (data.players || []).forEach((p) => scores.set(p.id, { id: p.id, name: p.name, color: p.color, rolls: [], total: 0 }));
        anim = null; pending = []; standing = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        Q.sfx.whoosh();
        return;
      }
      if (name === 'bowling:roll' && data) {
        if (anim && anim.t < 2.5) pending.push(data); else startRoll(data);
      }
      if (name === 'bowling:finish') Q.sfx.win();
    }

    function startRoll(d) {
      if (d.roll === 1) standing = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const standArr = [...standing];
      const knockedSet = new Set();
      if (d.pins >= standArr.length && d.pins > 0) {
        standArr.forEach((i) => knockedSet.add(i));
      } else if (d.pins > 0) {
        const sh = U.shuffle(standArr);
        sh.slice(0, d.pins).forEach((i) => knockedSet.add(i));
      }
      standing = new Set(standArr.filter((i) => !knockedSet.has(i)));
      const knocked = [...knockedSet].map((idx) => {
        const p = pinPos(idx);
        const ang = (p.x < CX ? -1 : 1) * (0.4 + Math.random() * 0.9);
        return { idx, ...p, vx: Math.sin(ang) * (160 + Math.random() * 160) + (p.x - CX) * 1.4, vy: 120 + Math.random() * 140, rot: 0, vr: ang * (5 + Math.random() * 6), alpha: 1 };
      });
      let targetX = CX + (Math.random() - .5) * 30;
      let gutter = false;
      if (d.pins > 0 && knocked.length) {
        targetX = knocked.reduce((s, k) => s + k.x, 0) / knocked.length + (Math.random() - .5) * 18;
      } else {
        gutter = true;
        targetX = CX + (Math.random() < 0.5 ? -1 : 1) * 320;
      }
      anim = {
        t: 0, d, knocked, gutter, landed: false, bannerShown: false,
        ball: { x0: CX + (Math.random() - .5) * 120, y0: 900, x1: targetX, y1: PINS_Y + 26, curve: (Math.random() - .5) * 60 },
        knockedAt: null, resultShown: false
      };
      // update scoreboard display
      let sc = scores.get(d.playerId);
      if (!sc) { sc = { id: d.playerId, name: d.name, color: d.color, rolls: [], total: 0 }; scores.set(d.playerId, sc); }
      if (d.roll === 1) { sc.rolls = [d.pins]; sc.total = d.strike ? 10 : d.pins; }
      else { sc.rolls = [sc.rolls[0], d.pins]; sc.total = d.frameTotal; }
      sc.name = d.name; sc.color = d.color;
      Q.sfx.whoosh();
    }

    /* ── drawing ── */
    function drawHall(t) {
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#05070D'); bg.addColorStop(0.5, '#0A0E22'); bg.addColorStop(1, '#070A14');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // neon sign
      ctx.save();
      ctx.shadowColor = '#00F0FF'; ctx.shadowBlur = 26;
      ctx.fillStyle = '#7DF3FF'; ctx.font = '900 54px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('BOWLING', 40, 60);
      ctx.restore();
      // back wall stripes
      ctx.fillStyle = 'rgba(0,240,255,.035)';
      for (let i = 0; i < 18; i++) ctx.fillRect(0, 120 + i * 44, 1040, 18);
      // masking unit above pins
      ctx.fillStyle = '#0E1A36'; U.roundRect(ctx, 360, 122, 540, 78, 14); ctx.fill();
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 3; U.roundRect(ctx, 360, 122, 540, 78, 14); ctx.stroke();
      ctx.fillStyle = '#E8FAFF'; ctx.font = '900 36px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('STRIKE ZONE', CX, 162);

      // gutters
      ctx.fillStyle = '#03060E';
      ctx.beginPath(); ctx.moveTo(214, LANE_BOT + 20); ctx.lineTo(384, 196); ctx.lineTo(388, 196); ctx.lineTo(252, LANE_BOT + 20); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(1042, LANE_BOT + 20); ctx.lineTo(872, 196); ctx.lineTo(868, 196); ctx.lineTo(1004, LANE_BOT + 20); ctx.closePath(); ctx.fill();
      // lane
      const lane = ctx.createLinearGradient(0, 196, 0, LANE_BOT + 20);
      lane.addColorStop(0, '#0E2246'); lane.addColorStop(0.4, '#15305E'); lane.addColorStop(1, '#1E3F72');
      ctx.fillStyle = lane;
      ctx.beginPath(); ctx.moveTo(252, LANE_BOT + 20); ctx.lineTo(388, 196); ctx.lineTo(868, 196); ctx.lineTo(1004, LANE_BOT + 20); ctx.closePath(); ctx.fill();
      // boards
      ctx.strokeStyle = 'rgba(0,240,255,.18)'; ctx.lineWidth = 2;
      for (let i = 1; i < 12; i++) {
        ctx.beginPath();
        ctx.moveTo(U.lerp(252, 1004, i / 12), LANE_BOT + 20);
        ctx.lineTo(U.lerp(388, 868, i / 12), 196);
        ctx.stroke();
      }
      // oil sheen
      const sheen = ctx.createLinearGradient(0, 196, 0, 600);
      sheen.addColorStop(0, 'rgba(0,240,255,.14)'); sheen.addColorStop(1, 'rgba(0,240,255,0)');
      ctx.fillStyle = sheen;
      ctx.beginPath(); ctx.moveTo(300, 640); ctx.lineTo(400, 196); ctx.lineTo(856, 196); ctx.lineTo(956, 640); ctx.closePath(); ctx.fill();
      // arrows
      ctx.fillStyle = 'rgba(0,240,255,.4)';
      for (let i = 0; i < 7; i++) {
        const ax = U.lerp(360, 896, i / 6), ay = 640 - Math.abs(i - 3) * 8;
        ctx.beginPath(); ctx.moveTo(ax, ay - 16); ctx.lineTo(ax + 13, ay + 8); ctx.lineTo(ax - 13, ay + 8); ctx.closePath(); ctx.fill();
      }
      // foul line
      ctx.strokeStyle = '#00F0FF'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(258, LANE_BOT - 20); ctx.lineTo(998, LANE_BOT - 20); ctx.stroke();
    }

    function drawPinStanding(x, y, s) {
      ctx.save();
      ctx.translate(x, y); ctx.scale(s, s);
      // shadow
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(0, 24, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
      // body
      const pg = ctx.createLinearGradient(-14, 0, 14, 0);
      pg.addColorStop(0, '#e2e8f0'); pg.addColorStop(0.45, '#ffffff'); pg.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(-9, -34); ctx.quadraticCurveTo(-16, -26, -10, -16);
      ctx.quadraticCurveTo(-20, 0, -17, 14); ctx.quadraticCurveTo(-14, 24, 0, 24);
      ctx.quadraticCurveTo(14, 24, 17, 14); ctx.quadraticCurveTo(20, 0, 10, -16);
      ctx.quadraticCurveTo(16, -26, 9, -34); ctx.quadraticCurveTo(0, -38, -9, -34);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.8; ctx.stroke();
      // stripes
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(-8, -22); ctx.lineTo(8, -22); ctx.moveTo(-7, -16); ctx.lineTo(7, -16); ctx.stroke();
      ctx.restore();
    }

    function drawBall(x, y, r, color) {
      const bg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      bg.addColorStop(0, U.shade(color || '#7c3aed', 0.6)); bg.addColorStop(0.6, color || '#7c3aed'); bg.addColorStop(1, U.shade(color || '#7c3aed', -0.45));
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x + r * 0.2, y + r * 0.6, r * 0.95, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      [[-0.3, -0.2], [0.05, -0.35], [0.1, 0.05]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, r * 0.14, 0, Math.PI * 2); ctx.fill(); });
      ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.42, r * 0.24, r * 0.14, -0.5, 0, Math.PI * 2); ctx.fill();
    }

    function drawLaneState(t, dt) {
      // standing pins
      for (const idx of standing) {
        const p = pinPos(idx);
        drawPinStanding(p.x, p.y, p.scale);
      }
      if (!anim) return;

      // knocked pins animation
      for (const k of anim.knocked) {
        if (!anim.landed) { drawPinStanding(k.x, k.y, k.scale); continue; }
        if (k.alpha <= 0) continue;
        ctx.save();
        ctx.globalAlpha = k.alpha;
        ctx.translate(k.x + k.dx, k.y + k.dy);
        ctx.rotate(k.rot);
        // fallen pin drawn lying
        drawPinStanding(0, 0, k.scale * 0.92);
        ctx.restore();
      }

      // ball
      if (!anim.landed) {
        const p = U.clamp(anim.t / ROLL_DUR, 0, 1);
        const e = p * p * (3 - 2 * p);
        const x = U.lerp(anim.ball.x0, anim.ball.x1, e) + Math.sin(e * Math.PI) * anim.ball.curve;
        const y = U.lerp(anim.ball.y0, anim.ball.y1, e);
        const r = U.lerp(26, 11, e);
        drawBall(x, y, r, anim.d.color);
      }

      // result banner
      if (anim.resultShown) {
        const d = anim.d;
        const age = anim.t - ROLL_DUR - 0.3;
        const sc = 1 + Math.max(0, 0.25 - age) * 2.4;
        let txt, col;
        if (d.strike) { txt = '🔥 STRIKE!!'; col = '#fde047'; }
        else if (d.spare) { txt = '✨ SPARE!'; col = '#a7f3d0'; }
        else if (d.pins === 0) { txt = '😅 GUTTER…'; col = '#93c5fd'; }
        else { txt = `${d.pins}핀!`; col = '#ffffff'; }
        ctx.save();
        ctx.translate(CX, 420); ctx.scale(sc, sc);
        ctx.font = '900 84px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(15,23,42,.9)';
        ctx.strokeText(txt, 0, 0);
        ctx.fillStyle = col; ctx.fillText(txt, 0, 0);
        ctx.font = '900 30px sans-serif';
        ctx.strokeStyle = 'rgba(15,23,42,.9)'; ctx.lineWidth = 8;
        ctx.strokeText(`${d.name} · ${d.roll}구`, 0, 62);
        ctx.fillStyle = '#fff'; ctx.fillText(`${d.name} · ${d.roll}구`, 0, 62);
        ctx.restore();
      }
    }

    function drawScorecard(t) {
      const px = 1052, py = 100, pw = 524, ph = 760;
      ctx.fillStyle = 'rgba(10,16,36,.86)'; U.roundRect(ctx, px, py, pw, ph, 24); ctx.fill();
      ctx.strokeStyle = 'rgba(129,140,248,.55)'; ctx.lineWidth = 3; U.roundRect(ctx, px, py, pw, ph, 24); ctx.stroke();
      ctx.fillStyle = '#e0e7ff'; ctx.font = '900 30px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('🎳 스코어카드', px + 26, py + 42);

      // header
      const hx = px + 26, hy = py + 84;
      ctx.fillStyle = '#94a3b8'; ctx.font = '800 17px sans-serif';
      ctx.fillText('선수', hx + 28, hy);
      ctx.textAlign = 'center';
      ctx.fillText('1구', px + pw - 176, hy);
      ctx.fillText('2구', px + pw - 108, hy);
      ctx.fillText('합계', px + pw - 44, hy);

      const list = [...scores.values()].sort((a, b) => b.total - a.total);
      const curId = anim ? anim.d.playerId : (g && g.current ? g.current.playerId : null);
      const maxRows = 11;
      let rows = list;
      if (list.length > maxRows) {
        const ci = list.findIndex((x) => x.id === curId);
        let start = Math.max(0, Math.min(list.length - maxRows, (ci >= 0 ? ci : 0) - Math.floor(maxRows / 2)));
        rows = list.slice(start, start + maxRows);
      }
      rows.forEach((p, i) => {
        const y = py + 104 + i * 56;
        const cur = p.id === curId;
        ctx.fillStyle = cur ? 'rgba(250,204,21,.16)' : (i % 2 === 0 ? 'rgba(30,41,59,.55)' : 'rgba(30,41,59,.28)');
        U.roundRect(ctx, hx, y, pw - 52, 48, 10); ctx.fill();
        if (cur) { ctx.strokeStyle = 'rgba(250,204,21,.7)'; ctx.lineWidth = 2; U.roundRect(ctx, hx, y, pw - 52, 48, 10); ctx.stroke(); }
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(hx + 18, y + 24, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 21px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(U.truncate(p.name, 9), hx + 34, y + 25);

        const r1 = p.rolls[0], r2 = p.rolls[1];
        const chip = (val, cx, isFirst) => {
          ctx.font = '900 22px sans-serif'; ctx.textAlign = 'center';
          let txt = '-', col = '#64748b';
          if (val != null) {
            if (isFirst && val === 10) { txt = 'X'; col = '#fde047'; }
            else if (!isFirst && r1 != null && r1 + val === 10 && r1 !== 10) { txt = '/'; col = '#86efac'; }
            else if (val === 0) { txt = '-'; col = '#94a3b8'; }
            else { txt = String(val); col = '#fff'; }
          }
          ctx.fillStyle = col; ctx.fillText(txt, cx, y + 25);
        };
        chip(r1, px + pw - 176, true);
        chip(r2, px + pw - 108, false);
        ctx.fillStyle = '#93c5fd'; ctx.font = '900 24px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(p.total), px + pw - 44, y + 25);
      });

      // footer info
      if (g && g.progress) {
        ctx.fillStyle = '#94a3b8'; ctx.font = '800 19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`진행 ${g.progress.done} / ${g.progress.total} 투구`, px + pw / 2, py + ph - 26);
      }
    }

    function drawTopHud(t) {
      ctx.fillStyle = 'rgba(8,15,35,.72)'; U.roundRect(ctx, 24, 20, 230, 52, 26); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('🎳 볼링', 46, 47);
      if (anim && !anim.landed) {
        ctx.fillStyle = 'rgba(8,15,35,.78)'; U.roundRect(ctx, W / 2 - 190, 16, 380, 52, 26); ctx.fill();
        ctx.fillStyle = '#7DF3FF'; ctx.font = '900 26px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`${anim.d.name} — ${anim.d.roll}구`, W / 2, 43);
      }
    }

    function loop(ts) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
      lastTs = ts; time += dt;

      if (anim) {
        anim.t += dt;
        if (!anim.landed && anim.t >= ROLL_DUR) {
          anim.landed = true;
          // init knocked pin trajectories
          anim.knocked.forEach((k) => { k.dx = 0; k.dy = 0; k.vx = k.vx; k.vy = k.vy; k.rot = 0; k.alpha = 1; k.landedAt = anim.t; });
          if (anim.knocked.length) Q.sfx.pop();
          if (anim.d.strike) Q.sfx.win(); else if (anim.d.spare) Q.sfx.correct();
          anim.knockedAt = anim.t;
        }
        if (anim.landed) {
          const kt = anim.t - anim.knockedAt;
          anim.knocked.forEach((k) => {
            const step = 1 / 60;
            k.vy += 900 * step; k.dy += k.vy * step * 0.9; k.dx += k.vx * step; k.rot += k.vr * step;
            if (k.dy > 44) { k.dy = 44; k.vy = 0; k.vr *= 0.9; }
            k.alpha = kt > 1.3 ? Math.max(0, 1 - (kt - 1.3) / 0.5) : 1;
          });
          if (!anim.resultShown && kt >= 0.28) { anim.resultShown = true; }
          if (anim.t >= 2.75) {
            anim = null;
            if (pending.length) startRoll(pending.shift());
          }
        }
      }

      drawHall(time);
      drawLaneState(time, dt);
      drawScorecard(time);
      drawTopHud(time);

      for (const c of confettiParts) {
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
