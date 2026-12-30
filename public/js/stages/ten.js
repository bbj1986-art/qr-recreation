/* 🙈 눈감고 10초 — host stage renderer (DOM, no timing shown while running) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.ten = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};
    let counts = { counting: 0, stopped: 0, total: 0 };
    let starsHtml = '';

    function makeStars() {
      let h = '';
      for (let i = 0; i < 80; i++) {
        const x = (i * 197.3 + 13) % 100, y = (i * 61.7 + 7) % 88;
        const sz = 1 + (i % 4) * 0.7;
        const dur = 2 + (i % 5) * 0.6, del = (i % 7) * 0.4;
        h += `<span class="ten-star" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;width:${sz}px;height:${sz}px;animation-duration:${dur}s;animation-delay:${del}s"></span>`;
      }
      return h;
    }

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('ten')}</div>
        <div class="sti-name">눈감고 10초</div>
        <div class="sti-desc">눈을 감고 마음속으로 10초를 세어 멈춘다! 오차가 적을수록 승리</div>
        <div class="sti-hint">▶ 시작을 누르면 관객의 도전이 시작됩니다</div>
      </div>`;
      q = {};
    }

    function buildPlaying() {
      starsHtml = starsHtml || makeStars();
      ui.innerHTML = `<div class="ten-stage">
        <div class="ten-stars">${starsHtml}</div>
        <div class="ten-moon"></div>
        <div class="ten-title">눈을 감고 <span data-n>10</span>초를 세어보세요!</div>
        <div class="ten-pulse">
          <div class="ten-ring"></div><div class="ten-ring"></div><div class="ten-ring"></div>
          <div class="ten-emoji">${Q.icon('ten')}</div>
        </div>
        <div class="ten-sub">마음속으로 세고, 정확하다 싶을 때<br>스마트폰의 <b>[멈춤!]</b> 버튼을 누르세요</div>
        <div class="ten-counts" data-counts></div>
      </div>`;
      q = { n: ui.querySelector('[data-n]'), counts: ui.querySelector('[data-counts]') };
    }

    function renderCounts() {
      if (!q.counts) return;
      q.counts.innerHTML = `시작 <b>${counts.counting}</b>명 · 멈춤 <b>${counts.stopped}</b>명 / 전체 <b>${counts.total}</b>명`;
    }

    function buildResults(results) {
      if (!results || results.length === 0) {
        ui.innerHTML = `<div class="stage-title-idle">
          <div class="sti-emoji">${Q.icon('target')}</div>
          <div class="sti-name">기록한 참가자가 없어요</div>
          <div class="sti-desc">관객이 /play에서 [시작] → [멈춤]을 누르면 기록이 남습니다</div>
        </div>`;
        q = {};
        return;
      }
      const top = results.slice(0, 3).map((r) => ({
        rank: r.rank, name: r.nickname, color: '#ffffff',
        detail: `${(r.elapsedMs / 1000).toFixed(3)}초 · 오차 ${r.diffMs}ms`
      }));
      const rest = results.slice(3, 8).map((r) => `${r.rank}위 ${U.escapeHtml(r.nickname)} ${(r.elapsedMs / 1000).toFixed(3)}초(오차 ${r.diffMs}ms)`).join(' · ');
      ui.innerHTML = U.podiumHtml({
        title: '눈감고 10초 — 결과 발표!',
        subtitle: `목표 ${(g ? g.targetMs / 1000 : 10).toFixed(0)}.00초 · 가장 정확한 사람은?`,
        top
      }) + (rest ? `<div class="ten-rest">${rest}</div>` : '');
      q = {};
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'ten') return;
      counts = { counting: g.counting || 0, stopped: g.stopped || 0, total: g.totalPlayers || s.participants.length || 0 };
      if (s.phase === 'lobby') { mode = 'idle'; buildIdle(); return; }
      if (s.phase === 'finished' || g.status === 'finished') {
        if (mode !== 'results') { mode = 'results'; buildResults(g.results || []); }
        return;
      }
      if (mode !== 'playing') { mode = 'playing'; buildPlaying(); }
      if (q.n) q.n.textContent = Math.round(g.targetMs / 1000);
      renderCounts();
    }

    return {
      update: applyState,
      tick(frame) {
        if (!frame || frame.t !== 'ten') return;
        counts.counting = frame.counting || 0; counts.stopped = frame.stopped || 0;
        if (frame.targetMs) counts.target = frame.targetMs;
        renderCounts();
      },
      event(name, data) {
        if (name === 'ten:start') { Q.sfx.whoosh(); }
        if (name === 'ten:result') { Q.sfx.win(); }
        if (name === 'paused') { /* noop */ }
      },
      destroy() { ui.remove(); }
    };
  };
})();
