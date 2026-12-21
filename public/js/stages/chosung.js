/* 🔤 초성 퀴즈 — host stage renderer (DOM) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.chosung = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};
    let feed = [];            // live correct banners [{nickname, answer, rank, points, id}]
    let liveWinners = [];     // from events within a round
    let raf = null, lastTickSec = -1;
    let lastRound = -1, lastStatus = '';

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">🔤</div>
        <div class="sti-name">초성 퀴즈</div>
        <div class="sti-desc">초성을 보고 정답을 입력! 빠른 정답자가 점수를 따갑니다</div>
        <div class="sti-hint">호스트가 문제를 출제하면 시작됩니다</div>
      </div>`;
      q = {};
    }

    function buildStage() {
      ui.innerHTML = `<div class="cs-stage">
        <div class="cs-head">
          <div class="cs-round" data-r>READY</div>
          <div class="cs-title">🔤 초성 퀴즈</div>
        </div>
        <div class="cs-tiles" data-tiles></div>
        <div class="cs-hint" data-hint></div>
        <div class="cs-timer"><div class="cs-timer-bar" data-bar></div></div>
        <div class="cs-feed" data-feed></div>
        <div class="cs-reveal" data-reveal style="display:none"></div>
      </div>`;
      q = {
        r: ui.querySelector('[data-r]'), tiles: ui.querySelector('[data-tiles]'), hint: ui.querySelector('[data-hint]'),
        bar: ui.querySelector('[data-bar]'), feed: ui.querySelector('[data-feed]'), reveal: ui.querySelector('[data-reveal]')
      };
    }

    function renderTiles(ch) {
      const chars = Array.from(String(ch || '').replace(/\s+/g, ''));
      q.tiles.innerHTML = chars.map((c, i) => `<div class="cs-tile" style="animation-delay:${i * 0.09}s">${U.escapeHtml(c)}</div>`).join('');
    }

    function renderFeed() {
      if (!q.feed) return;
      const items = feed.slice(-4);
      q.feed.innerHTML = items.map((w) =>
        `<div class="cs-feed-item">🎉 ${w.rank}등 <b>${U.escapeHtml(w.nickname)}</b> → <span class="ans">${U.escapeHtml(w.answer)}</span> <span>+${w.points}점</span></div>`
      ).join('');
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'chosung') return;
      if (s.phase === 'lobby') { mode = 'idle'; buildIdle(); lastStatus = ''; lastRound = -1; return; }
      if (mode !== 'stage') { mode = 'stage'; buildStage(); lastRound = -1; lastStatus = ''; }

      if (g.round !== lastRound) {
        lastRound = g.round;
        feed = []; liveWinners = []; lastTickSec = -1;
        if (g.chosung) renderTiles(g.chosung);
        q.hint.textContent = g.hint ? `힌트: ${g.hint}` : '';
        if (q.feed) q.feed.innerHTML = '';
        q.reveal.style.display = 'none';
        q.reveal.innerHTML = '';
      } else if (g.status === 'open') {
        if (q.tiles.dataset.ch !== g.chosung) { renderTiles(g.chosung); }
        q.hint.textContent = g.hint ? `힌트: ${g.hint}` : '';
      }
      q.tiles.dataset.ch = g.chosung || '';
      q.r.textContent = g.round > 0 ? `ROUND ${g.round}` : 'READY';

      if (g.status === 'revealed') {
        q.bar.style.width = '0%';
        q.reveal.style.display = 'block';
        const winners = (g.winners && g.winners.length ? g.winners : liveWinners);
        const medals = ['🥇', '🥈', '🥉'];
        const wHtml = winners.length
          ? `<div style="font-size:1.2em;margin-top:.5em">${winners.slice(0, 4).map((w, i) => `${medals[i] || (i + 1) + '위'} ${U.escapeHtml(w.nickname)} <span style="color:#fde047">${U.escapeHtml(w.answer)}</span>`).join(' &nbsp;·&nbsp; ')}</div>`
          : '<div style="font-size:1.3em;color:#94a3b8;margin-top:.5em">정답자가 없습니다 😅</div>';
        q.reveal.innerHTML = `<div class="label">정답은</div><div class="answer">${U.escapeHtml((g.answers || []).join(' / '))}</div>${wHtml}`;
      } else if (g.status === 'open') {
        q.reveal.style.display = 'none';
      } else {
        q.reveal.style.display = 'none';
      }
      if (g.status !== 'open') q.bar.classList.remove('low');
      lastStatus = g.status;
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (!g || !q.bar || mode !== 'stage') return;
      if (g.status === 'open' && g.endsAt) {
        const left = Math.max(0, g.endsAt - Date.now());
        const frac = U.clamp(left / g.timeLimitMs, 0, 1);
        q.bar.style.width = (frac * 100) + '%';
        q.bar.classList.toggle('low', frac < 0.3);
        const sec = Math.ceil(left / 1000);
        if (frac < 0.35 && sec !== lastTickSec && sec > 0) { lastTickSec = sec; Q.sfx.tick(); }
      } else if (q.bar) q.bar.style.width = '0%';
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick() {},
      event(name, data) {
        if (name === 'chosung:ask') {
          feed = []; liveWinners = []; lastTickSec = -1;
          if (q.feed) q.feed.innerHTML = '';
          if (q.reveal) { q.reveal.style.display = 'none'; }
          if (data && data.chosung && mode === 'stage') { renderTiles(data.chosung); q.tiles.dataset.ch = data.chosung; }
          if (data) q.hint.textContent = data.hint ? `힌트: ${data.hint}` : '';
          if (q.r) q.r.textContent = data ? `ROUND ${data.round}` : 'READY';
        }
        if (name === 'chosung:correct' && data) {
          feed.push(data); liveWinners.push(data);
          renderFeed();
          Q.sfx.correct();
        }
        if (name === 'chosung:reveal') { Q.sfx.win(); }
      },
      destroy() { cancelAnimationFrame(raf); ui.remove(); }
    };
  };
})();
