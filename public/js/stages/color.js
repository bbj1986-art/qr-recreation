/* 🌈 색깔 눈치 게임 — host stage renderer (DOM) */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils;

  Q.stages.color = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};
    let answered = 0;
    let raf = null;
    let viewKey = '';

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('color')}</div>
        <div class="sti-name">색깔 눈치 게임</div>
        <div class="sti-desc">글자가 아니라 "색깔"을 찾아라! 틀리면 탈락</div>
        <div class="sti-hint">▶ 시작을 누르면 라운드가 자동으로 진행됩니다</div>
      </div>`;
      q = {}; viewKey = '';
    }

    function buildRound(round) {
      const target = Q.colorById(g.target) || { name: g.target, hex: '#fff' };
      const ink = Q.colorById(g.ink) || { hex: '#fff' };
      ui.innerHTML = `<div class="color-stage">
        <div class="color-head">
          <div class="color-round">라운드 ${g.round} / ${g.maxRounds}</div>
          <div class="color-timer"><div class="color-timer-bar" data-bar style="background:${ink.hex}"></div></div>
          <div class="color-alive">생존 ${g.aliveCount}명</div>
        </div>
        <div class="color-word" style="color:${ink.hex}">${U.escapeHtml(target.name)}</div>
        <div class="color-hint">글자가 아니라 <b>색깔</b>을 찾으세요! · 응답 <span data-ans>0</span>명</div>
        <div class="color-dots">${(g.activeColors || []).map((id) => {
          const c = Q.colorById(id) || { hex: '#888' };
          return `<span class="color-dot" style="background:${c.hex}"></span>`;
        }).join('')}</div>
      </div>`;
      q = { bar: ui.querySelector('[data-bar]'), ans: ui.querySelector('[data-ans]'), root: ui.querySelector('.color-stage') };
      viewKey = 'round-' + g.round;
      Q.sfx.tick();
    }

    function buildResult(rr) {
      const target = Q.colorById(rr.target) || { name: rr.target, hex: '#fff' };
      const ink = Q.colorById(rr.ink) || { name: '?' };
      const elim = (rr.eliminated || []).slice(0, 10).map((e) => `<span>${U.escapeHtml(e.nickname)}</span>`).join('');
      ui.innerHTML = `<div class="color-stage">
        <div class="color-result">
          <div class="cr-title">라운드 ${rr.round} 결과</div>
          <div class="cr-answer" style="color:${target.hex}">${U.escapeHtml(target.name)}</div>
          <div class="cr-ink">정답 색: ${U.escapeHtml(target.name)} · 글자 색: ${U.escapeHtml(ink.name)}</div>
          <div class="cr-stats"><span class="ok">✅ 정답 ${rr.correct}명</span> &nbsp;&nbsp; <span class="no">${g.teamMode ? '❌ 오답 ' + rr.wrong + '명' : '❌ 탈락 ' + rr.wrong + '명'}</span></div>
          ${elim ? `<div class="color-elim">${elim}</div>` : ''}
          <div class="color-next">${(g.status === 'finished') ? '결과 집계 중…' : (g.round >= g.maxRounds ? '마지막 라운드! 결과 집계 중…' : '다음 라운드 준비 중…')}</div>
        </div>
      </div>`;
      q = {};
      viewKey = 'result-' + rr.round;
    }

    function buildWaiting() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('color')}</div>
        <div class="sti-name">준비 중…</div>
        <div class="sti-desc">곧 첫 번째 라운드가 시작됩니다! 색깔을 눈 크게 뜨고 보세요</div>
      </div>`;
      q = {};
      viewKey = 'waiting';
    }

    function buildFinished(results) {
      if (!results || !results.length) {
        ui.innerHTML = `<div class="stage-title-idle"><div class="sti-emoji">${Q.icon('racing')}</div><div class="sti-name">게임 종료</div><div class="sti-desc">참가자가 없어 결과가 없습니다</div></div>`;
        q = {}; viewKey = 'finished-empty';
        return;
      }
      const top = results.slice(0, 3).map((r) => ({
        rank: r.rank, name: r.nickname, color: r.color || '#fff',
        detail: g.teamMode ? `${r.score}점` : `${r.score}점 · ${r.survived ? '🏆 최후의 생존자' : (r.outRound ? r.outRound + '라운드 탈락' : '')}`
      }));
      const rest = results.slice(3, 9).map((r) => `${r.rank}위 ${U.escapeHtml(r.nickname)} (${r.score}점)`).join(' · ');
      ui.innerHTML = U.podiumHtml({
        title: '색깔 눈치 게임 결과',
        subtitle: g.teamMode ? '단체전 팀 순위' : `${g.maxRounds}라운드 도전 · 끝까지 살아남은 승자!`,
        top
      }) + (rest ? `<div class="ten-rest">${rest}</div>` : '');
      q = {};
      viewKey = 'finished-' + g.round;
    }

    function applyState(s) {
      state = s; g = s.game;
      if (!g || g.id !== 'color') return;

      if (s.phase === 'lobby') { mode = 'idle'; buildIdle(); return; }
      if (s.phase === 'finished' || g.status === 'finished') {
        mode = 'results';
        if (!viewKey.startsWith('finished')) buildFinished(g.results || []);
        return;
      }
      if (g.status === 'round' && g.target) {
        mode = 'round';
        if (viewKey !== 'round-' + g.round) { answered = 0; buildRound(); }
        if (q.ans) q.ans.textContent = g.answered != null ? g.answered : answered;
        if (q.bar) {
          const left = g.deadline ? Math.max(0, g.deadline - Date.now()) : g.winMs;
          q.bar.style.width = (U.clamp(left / g.winMs, 0, 1) * 100) + '%';
        }
        return;
      }
      if (g.status === 'intermission' && g.roundResults) {
        mode = 'result';
        if (viewKey !== 'result-' + g.roundResults.round) buildResult(g.roundResults);
        return;
      }
      mode = 'waiting';
      if (viewKey !== 'waiting') buildWaiting();
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (mode !== 'round' || !g || !q.bar || !g.deadline) return;
      const left = Math.max(0, g.deadline - Date.now());
      q.bar.style.width = (U.clamp(left / g.winMs, 0, 1) * 100) + '%';
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick(frame) {
        if (!frame || frame.t !== 'color') return;
        answered = frame.answered || 0;
        if (q.ans && g && g.status === 'round' && frame.round === g.round) q.ans.textContent = answered;
      },
      event(name, data) {
        if (name === 'color:roundEnd' && data) {
          if (data.correct > 0) Q.sfx.correct(); else Q.sfx.wrong();
        }
        if (name === 'color:finish') Q.sfx.win();
      },
      destroy() { cancelAnimationFrame(raf); ui.remove(); }
    };
  };
})();
