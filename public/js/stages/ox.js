/* ⭕ OX 퀴즈 — host stage renderer (DOM)
 * 30문항 (넌센스·역사·상식) · 난이도별 배점(하1/중2/상3) · 10초 타이머 ·
 * 실시간 누적 순위 · 전체 순위 모달 · 정답/해설 공개 */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils, esc = U.escapeHtml;

  function diffClass(d) { return d === '하' ? 'ha' : d === '상' ? 'sang' : 'jung'; }

  Q.stages.ox = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};                 // cached DOM refs
    let live = { O: 0, X: 0, answered: 0 };
    let lastRound = 0, lastSec = -1;
    let raf = null;
    let clockOffset = 0;        // serverNow - Date.now()
    let tickBase = null;        // { remainingMs, at, round }
    let podiumShown = false;
    let rankModalOpen = false;

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('ox')}</div>
        <div class="sti-name">OX 퀴즈</div>
        <div class="sti-desc">넌센스·역사·상식 30문항 · 문제당 10초 · 하 1점 / 중 2점 / 상 3점</div>
        <div class="sti-hint">호스트가 [▶ 문제 시작]을 누르면 시작됩니다</div>
      </div>`;
      q = {};
      podiumShown = false;
    }

    function buildStage() {
      ui.innerHTML = `<div class="ox-stage">
        <div class="ox-bg-word ox-bw-o">O</div>
        <div class="ox-bg-word ox-bw-x">X</div>
        <div class="ox-main">
          <div class="ox-left">
            <div class="ox-head">
              <div class="ox-round" data-qno>READY</div>
              <div class="ox-chips">
                <span class="ox-chip cat" data-cat>—</span>
                <span class="ox-chip diff" data-diff>난이도 —</span>
                <span class="ox-chip pts" data-pts>+0점</span>
              </div>
              <span class="live-chip idle" data-live>STANDBY</span>
              <div class="ox-timer"><div class="ox-timer-bar" data-bar></div></div>
              <div class="ring-timer" data-ring>
                <svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"></circle><circle class="ring-prog" data-ringprog cx="60" cy="60" r="52" stroke-dasharray="326.73" stroke-dashoffset="0"></circle></svg>
                <div class="ox-tnum" data-tnum>10</div>
              </div>
            </div>
            <div class="ox-question" data-q></div>
            <div class="ox-answer-banner hidden" data-answerbanner></div>
            <div class="ox-choices">
              <div class="ox-choice ox-o" data-o>
                <div class="ox-symbol">${Q.icon('circleCheck')}</div><div class="ox-letter">O</div>
                <div class="ox-bar"><div class="ox-fill" data-ofill></div></div>
                <div class="ox-count" data-ocount>0명</div>
              </div>
              <div class="ox-choice ox-x" data-x>
                <div class="ox-symbol">${Q.icon('circleX')}</div><div class="ox-letter">X</div>
                <div class="ox-bar"><div class="ox-fill" data-xfill></div></div>
                <div class="ox-count" data-xcount>0명</div>
              </div>
            </div>
            <div class="ox-explain hidden" data-explain>
              <div class="ox-explain-label">${Q.icon('hint')} 해설</div>
              <div class="ox-explain-text" data-explain-text></div>
            </div>
          </div>
          <aside class="ox-rank">
            <div class="ox-rank-title">${Q.icon('trophy')} 실시간 순위</div>
            <div class="ox-rank-list" data-rank></div>
            <button type="button" class="ox-rank-btn" data-fullrank>${Q.icon('list')} 전체 순위 보기</button>
          </aside>
        </div>
      </div>`;
      q = {
        stage: ui.querySelector('.ox-stage'), qno: ui.querySelector('[data-qno]'),
        cat: ui.querySelector('[data-cat]'), diff: ui.querySelector('[data-diff]'), pts: ui.querySelector('[data-pts]'),
        bar: ui.querySelector('[data-bar]'), tnum: ui.querySelector('[data-tnum]'),
        ringWrap: ui.querySelector('[data-ring]'), ringProg: ui.querySelector('[data-ringprog]'),
        liveChip: ui.querySelector('[data-live]'),
        question: ui.querySelector('[data-q]'), answerBanner: ui.querySelector('[data-answerbanner]'),
        o: ui.querySelector('[data-o]'), x: ui.querySelector('[data-x]'),
        ofill: ui.querySelector('[data-ofill]'), xfill: ui.querySelector('[data-xfill]'),
        ocount: ui.querySelector('[data-ocount]'), xcount: ui.querySelector('[data-xcount]'),
        explain: ui.querySelector('[data-explain]'), explainText: ui.querySelector('[data-explain-text]'),
        rank: ui.querySelector('[data-rank]'), fullrank: ui.querySelector('[data-fullrank]')
      };
      if (q.fullrank) q.fullrank.onclick = openFullRanking;
      lastRound = 0; lastSec = -1; tickBase = null; podiumShown = false;
    }
    function setRing(frac) {
      if (!q.ringProg) return;
      const off = (326.73 * (1 - U.clamp(frac, 0, 1))).toFixed(2);
      try { q.ringProg.style.strokeDashoffset = off; } catch (e) { /* ignore */ }
      q.ringProg.setAttribute('stroke-dashoffset', off);
    }
    function setRingState(left) {
      if (!q.ringWrap) return;
      const crit = left <= 1000;
      q.ringWrap.classList.toggle('crit', crit);
      q.ringWrap.classList.toggle('low', left > 1000 && left <= 3000);
    }

    function rankList() {
      if (!state || !state.participants) return [];
      return state.participants;
    }

    function fullRankingHtml() {
      const ps = rankList();
      const medal = (r) => String(r);
      let html;
      if (!ps.length) {
        html = '<div class="empty">아직 참가자가 없습니다.</div>';
      } else {
        const rows = ps.map((p, i) => `<tr class="${i < 3 ? 'top' : ''}"><td class="r-rank">${medal(i + 1)}</td>` +
          `<td><span class="r-color" style="background:${esc(p.color || '#94a3b8')}"></span>${p.isSim ? '<span class="tag-sim">연습</span>' : ''}${esc(p.nickname)}${p.team ? ` <small>(${p.team}팀)</small>` : ''}</td>` +
          `<td class="r-num">${p.score}점</td></tr>`).join('');
        html = `<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th style="text-align:right">누적 점수</th></tr></thead><tbody>${rows}</tbody></table>`;
      }
      if (state && state.settings && state.settings.teamMode && state.teamScores && state.teamScores.length) {
        const trows = state.teamScores.map((t, i) => `<tr><td class="r-rank">${i + 1}</td>` +
          `<td><span class="r-color" style="background:${esc(t.color)}"></span>${esc(t.name)} <small>(${t.count}명)</small></td>` +
          `<td class="r-num">${t.score}점</td></tr>`).join('');
        html += `<div style="margin-top:14px"><div class="section-label" style="font-size:12px;font-weight:800;color:#94a3b8;margin-bottom:6px">🚩 팀 순위</div>` +
          `<table class="rank-table"><tbody>${trows}</tbody></table></div>`;
      }
      return html;
    }

    function openFullRanking() {
      rankModalOpen = true;
      host.showRankModal('OX 퀴즈 — 전체 순위', fullRankingHtml());
    }

    function refreshRankModalIfOpen() {
      if (!rankModalOpen) return;
      const m = document.getElementById('rankModal');
      if (!m || m.classList.contains('hidden')) { rankModalOpen = false; return; }
      host.showRankModal('OX 퀴즈 — 전체 순위', fullRankingHtml());
    }

    function renderRank() {
      if (!q.rank) return;
      const top = rankList().slice(0, 6);
      if (!top.length) {
        q.rank.innerHTML = '<div class="ox-rank-empty">아직 참가자가 없습니다</div>';
        return;
      }
      q.rank.innerHTML = top.map((p, i) => `<div class="ox-rank-row ${i === 0 ? 'first' : ''}">` +
        `<span class="rr-rank">${i + 1}</span>` +
        `<span class="rr-dot" style="background:${esc(p.color || '#94a3b8')}"></span>` +
        `<span class="rr-name">${p.isSim ? '<span class="tag-sim">연습</span>' : ''}${esc(p.nickname)}${p.team ? ` <small>${p.team}팀</small>` : ''}</span>` +
        `<span class="rr-pts">${p.score}점</span></div>`).join('');
    }

    function renderCounts() {
      if (!q.o) return;
      const revealed = g && g.status === 'revealed';
      const t = revealed && g.tally ? g.tally : live;
      const O = t.O || 0, X = t.X || 0;
      const total = Math.max(1, O + X);
      q.ofill.style.width = (O / total * 100) + '%';
      q.xfill.style.width = (X / total * 100) + '%';
      q.ocount.textContent = `${O}명 (${Math.round(O / total * 100)}%)`;
      q.xcount.textContent = `${X}명 (${Math.round(X / total * 100)}%)`;
    }

    function showPodium() {
      if (podiumShown) return;
      podiumShown = true;
      const ps = rankList();
      const top = ps.slice(0, 3).map((p, i) => ({ rank: i + 1, name: (p.isSim ? '[연습] ' : '') + p.nickname, color: p.color, detail: `${p.score}점` }));
      ui.innerHTML = U.podiumHtml({
        title: 'OX 퀴즈 최종 결과',
        subtitle: `${g && g.history ? g.history.length : (g ? g.round : 0)}문제 완료 · 누적 점수 순위`,
        top, fullLabel: '전체 순위 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = openFullRanking;
      q = {};
      Q.sfx.win();
    }

    function applyState(s) {
      state = s; g = s && s.game;
      if (!g || g.id !== 'ox') return;
      clockOffset = (s.serverNow || Date.now()) - Date.now();

      if (s.phase === 'lobby') {
        if (mode !== 'idle') { mode = 'idle'; buildIdle(); }
        return;
      }
      if (g.status === 'finished') {
        if (mode !== 'stage') { mode = 'stage'; buildStage(); }
        if (!podiumShown) showPodium();
        refreshRankModalIfOpen();
        return;
      }
      if (mode !== 'stage' || podiumShown) { mode = 'stage'; buildStage(); }
      if (g.round !== lastRound) {
        lastRound = g.round; live = { O: 0, X: 0, answered: 0 }; tickBase = null; lastSec = -1;
      }

      q.qno.textContent = g.isCustom ? '직접 출제' : (g.questionNo > 0 ? `문제 ${g.questionNo} / ${g.totalQuestions}` : 'READY');
      q.cat.textContent = g.categoryName || '—';
      q.diff.textContent = `난이도 ${g.difficulty || '-'}`;
      q.diff.className = 'ox-chip diff d-' + diffClass(g.difficulty);
      q.pts.textContent = `+${g.points || 0}점`;
      q.question.textContent = g.question || '곧 문제가 출제됩니다…';

      const revealed = g.status === 'revealed';
      q.o.classList.toggle('correct', revealed && g.answer === 'O');
      q.o.classList.toggle('wrong', revealed && g.answer !== 'O');
      q.x.classList.toggle('correct', revealed && g.answer === 'X');
      q.x.classList.toggle('wrong', revealed && g.answer !== 'X');

      if (revealed) {
        q.answerBanner.classList.remove('hidden');
        q.answerBanner.innerHTML = `✅ 정답은 <b>${esc(g.answer || '')}</b>! <span class="ox-pts-note">정답자 +${g.points || 0}점 · ${g.correctCount || 0}명</span>`;
        q.explain.classList.remove('hidden');
        q.explainText.textContent = g.explain || '해설이 없습니다.';
        if (g.tally) live = { O: g.tally.O, X: g.tally.X, answered: (g.tally.O || 0) + (g.tally.X || 0) };
      } else {
        q.answerBanner.classList.add('hidden');
        q.explain.classList.add('hidden');
        if (g.status === 'open' && g.liveTally) {
          live = { O: g.liveTally.O || 0, X: g.liveTally.X || 0, answered: (g.liveTally.O || 0) + (g.liveTally.X || 0) };
        }
      }

      if (g.status !== 'open') {
        if (q.bar) q.bar.style.width = '0%';
        if (q.tnum && revealed) { q.tnum.textContent = '0'; q.tnum.classList.remove('low'); }
        setRing(0);
        if (q.ringWrap) { q.ringWrap.classList.remove('low'); q.ringWrap.classList.remove('crit'); }
      }
      if (q.liveChip) {
        if (g.status === 'open') { q.liveChip.className = 'live-chip'; q.liveChip.textContent = 'LIVE'; }
        else if (revealed) { q.liveChip.className = 'live-chip paused'; q.liveChip.textContent = 'REVEAL'; }
        else { q.liveChip.className = 'live-chip idle'; q.liveChip.textContent = 'STANDBY'; }
      }
      renderCounts();
      renderRank();
      refreshRankModalIfOpen();
    }

    function serverNow() { return Date.now() + clockOffset; }
    function remainingMs() {
      if (!g || g.status !== 'open') return 0;
      if (tickBase && (!g.round || tickBase.round === g.round) && Date.now() - tickBase.at < 1500) {
        return Math.max(0, tickBase.remainingMs - (Date.now() - tickBase.at));
      }
      if (g.endsAt) return Math.max(0, g.endsAt - serverNow());
      return 0;
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (!g || !q.bar || mode !== 'stage' || podiumShown) return;
      if (g.status !== 'open') return;
      const left = remainingMs();
      const total = g.timeLimitMs || 10000;
      const frac = U.clamp(left / total, 0, 1);
      q.bar.style.width = (frac * 100) + '%';
      q.bar.classList.toggle('low', frac < 0.3);
      setRing(frac);
      setRingState(left);
      if (q.tnum) {
        q.tnum.textContent = String(Math.ceil(left / 1000));
        q.tnum.classList.toggle('low', frac < 0.3);
      }
      const sec = Math.ceil(left / 1000);
      if (frac < 0.35 && sec !== lastSec && sec > 0) { lastSec = sec; Q.sfx.tick(); }
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick(frame) {
        if (!frame || frame.t !== 'ox') return;
        if (frame.remainingMs != null && frame.status === 'open') {
          tickBase = { remainingMs: frame.remainingMs, at: Date.now(), round: frame.round };
        }
        if (g && g.status === 'open' && frame.O != null) {
          live = { O: frame.O || 0, X: frame.X || 0, answered: frame.answered || 0 };
          if (q.o) renderCounts();
        }
      },
      event(name, data) {
        if (name === 'ox:ask') { live = { O: 0, X: 0, answered: 0 }; lastSec = -1; tickBase = null; renderCounts(); }
        if (name === 'ox:reveal') {
          if (data && data.correctCount > 0) Q.sfx.correct(); else Q.sfx.wrong();
        }
        if (name === 'ox:finish') Q.sfx.win();
      },
      destroy() { cancelAnimationFrame(raf); ui.remove(); }
    };
  };
})();
