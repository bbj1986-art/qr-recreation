/* ⭕ OX 퀴즈 — host stage renderer (DOM) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.ox = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};                 // cached DOM refs
    let live = { O: 0, X: 0, answered: 0 };
    let lastStatus = '', lastRound = 0, lastTickSec = -1;
    let raf = null;

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">⭕❌</div>
        <div class="sti-name">OX 퀴즈</div>
        <div class="sti-desc">관객은 /play에서 O 또는 X를 누릅니다 · 실시간 집계!</div>
        <div class="sti-hint">호스트가 문제를 출제하면 시작됩니다</div>
      </div>`;
      q = {};
    }

    function buildStage() {
      ui.innerHTML = `<div class="ox-stage">
        <div class="ox-bg-word ox-bw-o">O</div>
        <div class="ox-bg-word ox-bw-x">X</div>
        <div class="ox-head">
          <div class="ox-round" data-r>READY</div>
          <div class="ox-timer"><div class="ox-timer-bar" data-bar></div></div>
        </div>
        <div class="ox-question" data-q></div>
        <div class="ox-choices">
          <div class="ox-choice ox-o" data-o>
            <div class="ox-symbol">⭕</div><div class="ox-letter">O</div>
            <div class="ox-bar"><div class="ox-fill" data-ofill></div></div>
            <div class="ox-count" data-ocount>0명</div>
          </div>
          <div class="ox-choice ox-x" data-x>
            <div class="ox-symbol">❌</div><div class="ox-letter">X</div>
            <div class="ox-bar"><div class="ox-fill" data-xfill></div></div>
            <div class="ox-count" data-xcount>0명</div>
          </div>
        </div>
        <div class="ox-badge" data-badge></div>
      </div>`;
      q = {
        r: ui.querySelector('[data-r]'), bar: ui.querySelector('[data-bar]'), bg: ui.querySelector('.ox-stage'),
        question: ui.querySelector('[data-q]'),
        o: ui.querySelector('[data-o]'), x: ui.querySelector('[data-x]'),
        ofill: ui.querySelector('[data-ofill]'), xfill: ui.querySelector('[data-xfill]'),
        ocount: ui.querySelector('[data-ocount]'), xcount: ui.querySelector('[data-xcount]'),
        badge: ui.querySelector('[data-badge]')
      };
    }

    function renderCounts() {
      if (!q.o) return;
      const revealed = g.status === 'revealed' && g.tally;
      const O = revealed ? g.tally.O : live.O;
      const X = revealed ? g.tally.X : live.X;
      const total = Math.max(1, O + X);
      q.ofill.style.width = (O / total * 100) + '%';
      q.xfill.style.width = (X / total * 100) + '%';
      q.ocount.textContent = `${O}명 (${Math.round(O / total * 100)}%)`;
      q.xcount.textContent = `${X}명 (${Math.round(X / total * 100)}%)`;
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'ox') return;
      if (s.phase === 'lobby') { mode = 'idle'; buildIdle(); lastStatus = ''; return; }
      if (mode !== 'stage') { mode = 'stage'; buildStage(); lastStatus = ''; lastRound = 0; }
      if (g.round !== lastRound) { lastRound = g.round; live = { O: 0, X: 0, answered: 0 }; }

      q.r.textContent = g.round > 0 ? `ROUND ${g.round}` : 'READY';
      q.question.textContent = g.question || '곧 문제가 출제됩니다…';

      const revealed = g.status === 'revealed';
      q.o.classList.toggle('correct', revealed && g.answer === 'O');
      q.o.classList.toggle('wrong', revealed && g.answer !== 'O');
      q.x.classList.toggle('correct', revealed && g.answer === 'X');
      q.x.classList.toggle('wrong', revealed && g.answer !== 'X');

      if (revealed) {
        q.badge.classList.remove('hide');
        q.badge.textContent = `정답은 ${g.answer}! 🎉`;
        q.badge.classList.add('show');
      } else {
        q.badge.classList.remove('show');
        q.badge.classList.add('hide');
      }

      if (g.status === 'open' && lastStatus !== 'open') { q.bg.classList.remove('reveal-bg'); }
      if (g.status !== 'open') q.bar.style.width = '0%';
      renderCounts();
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
        q.bar.style.background = frac < 0.3 ? '' : '';
        const sec = Math.ceil(left / 1000);
        if (frac < 0.35 && sec !== lastTickSec && sec > 0) { lastTickSec = sec; Q.sfx.tick(); }
      }
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick(frame) {
        if (!frame || frame.t !== 'ox') return;
        live = { O: frame.O || 0, X: frame.X || 0, answered: frame.answered || 0 };
        if (q.o) renderCounts();
      },
      event(name, data) {
        if (name === 'ox:ask') { live = { O: 0, X: 0, answered: 0 }; lastTickSec = -1; renderCounts(); }
        if (name === 'ox:reveal') {
          if (data && data.correctCount > 0) Q.sfx.correct(); else Q.sfx.wrong();
        }
      },
      destroy() { cancelAnimationFrame(raf); ui.remove(); }
    };
  };
})();
