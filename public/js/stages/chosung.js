/* 🔤 초성 퀴즈 — host stage renderer (DOM)
 * 300문항(5장르 × 3난이도) · 문제당 10초 타이머(0초 시 제출 마감) ·
 * 정답을 가장 빨리 쓴 순서로 1등 100점 · 순위별 -1점 (최소 10점) · 누적 합산 ·
 * 일시정지/재개 · 실시간 누적 순위 + 전체 순위 모달 */
(function () {
  'use strict';
  const Q = window.QRR, U = Q.utils, esc = U.escapeHtml;

  function diffClass(d) { return d === '하' ? 'ha' : d === '중' ? 'jung' : d === '상' ? 'sang' : 'custom'; }
  function fmtSec(ms) { return ((Math.max(0, ms || 0)) / 1000).toFixed(2) + '초'; }

  Q.stages.chosung = function (el, host) {
    const ui = document.createElement('div');
    ui.className = 'stage-ui';
    el.appendChild(ui);

    let state = null, g = null, mode = '';
    let q = {};
    let feed = [];              // recent correct banners [{nickname, rank, elapsedMs, points, answer}]
    let feedTimer = null;
    let lastRound = -1;
    let lastSec = -1;
    let raf = null;
    let clockOffset = 0;
    let tickBase = null;        // { remainingMs, at, round }
    let podiumShown = false;
    let rankModalOpen = false;

    function buildIdle() {
      ui.innerHTML = `<div class="stage-title-idle">
        <div class="sti-emoji">${Q.gameIcon('chosung')}</div>
        <div class="sti-name">초성 퀴즈</div>
        <div class="sti-desc">5장르(음식·도시·영화·나라·연예인) × 3난이도(하·중·상) 300문항 · 문제당 10초<br>1등 100점 · 순위별 -1점 (최소 10점) · 누적 합산</div>
        <div class="sti-hint">호스트가 [▶ 문제 시작]을 누르면 시작됩니다</div>
      </div>`;
      q = {};
      podiumShown = false;
    }

    function buildStage() {
      ui.innerHTML = `<div class="cs-stage">
        <div class="cs-main">
          <div class="cs-left">
            <div class="cs-head">
              <div class="cs-round" data-r>READY</div>
              <div class="cs-chips">
                <span class="cs-chip genre" data-genre>—</span>
                <span class="cs-chip diff" data-diff>난이도 —</span>
              </div>
              <span class="live-chip idle" data-live>STANDBY</span>
              <div class="cs-timer"><div class="cs-timer-bar" data-bar></div></div>
              <div class="ring-timer" data-ring>
                <svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"></circle><circle class="ring-prog" data-ringprog cx="60" cy="60" r="52" stroke-dasharray="326.73" stroke-dashoffset="0"></circle></svg>
                <div class="cs-tnum" data-tnum>10</div>
              </div>
            </div>
            <div class="cs-tiles" data-tiles></div>
            <div class="cs-hint" data-hint></div>
            <div class="cs-banner hidden" data-banner></div>
            <div class="cs-reveal" data-reveal style="display:none"></div>
            <div class="cs-feed" data-feed></div>
          </div>
          <aside class="ox-rank cs-rank">
            <div class="ox-rank-title">${Q.icon('trophy')} 실시간 순위</div>
            <div class="ox-rank-list" data-rank></div>
            <button type="button" class="ox-rank-btn" data-fullrank>${Q.icon('list')} 전체 순위 보기</button>
          </aside>
        </div>
      </div>`;
      q = {
        r: ui.querySelector('[data-r]'), genre: ui.querySelector('[data-genre]'), diff: ui.querySelector('[data-diff]'),
        bar: ui.querySelector('[data-bar]'), tnum: ui.querySelector('[data-tnum]'),
        ringWrap: ui.querySelector('[data-ring]'), ringProg: ui.querySelector('[data-ringprog]'),
        liveChip: ui.querySelector('[data-live]'),
        tiles: ui.querySelector('[data-tiles]'), hint: ui.querySelector('[data-hint]'),
        banner: ui.querySelector('[data-banner]'), reveal: ui.querySelector('[data-reveal]'),
        feed: ui.querySelector('[data-feed]'), rank: ui.querySelector('[data-rank]'), fullrank: ui.querySelector('[data-fullrank]')
      };
      if (q.fullrank) q.fullrank.onclick = openFullRanking;
      lastRound = -1; lastSec = -1; tickBase = null; feed = []; podiumShown = false;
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

    function renderTiles(ch) {
      if (!q.tiles) return;
      const chars = Array.from(String(ch || '').replace(/\s+/g, ''));
      q.tiles.innerHTML = chars.map((c, i) => `<div class="cs-tile" style="animation-delay:${i * 0.09}s">${esc(c)}</div>`).join('');
      q.tiles.dataset.ch = String(ch || '');
    }

    function renderFeed() {
      if (!q.feed) return;
      const items = feed.slice(-4);
      q.feed.innerHTML = items.map((w) =>
        `<div class="cs-feed-item">${Q.icon('check')} ${w.rank}등 <b>${esc(w.nickname)}</b> · ${fmtSec(w.elapsedMs)} → <span class="ans">${esc(w.answer || '')}</span> <span>+${w.points}점</span></div>`
      ).join('');
    }
    function scheduleFeed() {
      if (feedTimer) return;
      feedTimer = setTimeout(() => { feedTimer = null; try { renderFeed(); } catch (e) { /* ignore */ } }, 100);
    }

    function renderRank() {
      if (!q.rank) return;
      const rows = (g && g.ranking) ? g.ranking.slice(0, 6) : [];
      if (!rows.length) {
        q.rank.innerHTML = '<div class="ox-rank-empty">아직 참가자가 없습니다</div>';
        return;
      }
      q.rank.innerHTML = rows.map((p, i) => `<div class="ox-rank-row ${i === 0 ? 'first' : ''}">` +
        `<span class="rr-rank">${i + 1}</span>` +
        `<span class="rr-dot" style="background:${esc(p.color || '#94a3b8')}"></span>` +
        `<span class="rr-name">${p.isSim ? '<span class="tag-sim">연습</span>' : ''}${esc(p.nickname)}${p.team ? ` <small>${p.team}팀</small>` : ''} <small>정답 ${p.correctCount || 0}</small></span>` +
        `<span class="rr-pts">${p.score}점</span></div>`).join('');
    }

    function fullRankingHtml() {
      const rows = (g && g.ranking) ? g.ranking : [];
      const medal = (r) => String(r);
      let html;
      if (!rows.length) html = '<div class="empty">아직 참가자가 없습니다.</div>';
      else {
        const trs = rows.map((p) => {
          const last = p.lastRank ? `${fmtSec(p.lastElapsedMs)} · ${p.lastRank}등 +${p.lastPoints}점` : '—';
          return `<tr class="${p.rank <= 3 ? 'top' : ''}"><td class="r-rank">${medal(p.rank)}</td>` +
            `<td><span class="r-color" style="background:${esc(p.color || '#94a3b8')}"></span>${p.isSim ? '<span class="tag-sim">연습</span>' : ''}${esc(p.nickname)}${p.team ? ` <small>(${p.team}팀)</small>` : ''}</td>` +
            `<td class="r-num">${p.score}점</td><td class="r-num">${p.correctCount || 0}개</td><td class="r-num cs-last">${last}</td></tr>`;
        }).join('');
        html = `<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th style="text-align:right">누적 점수</th><th style="text-align:right">정답</th><th style="text-align:right">직전 문제</th></tr></thead><tbody>${trs}</tbody></table>`;
        if (g && g.rankingTotal > rows.length) html += `<div class="muted" style="margin-top:8px">상위 ${rows.length}명 / 전체 ${g.rankingTotal}명 표시</div>`;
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
      host.showRankModal('초성 퀴즈 — 전체 순위', fullRankingHtml());
    }
    function refreshRankModalIfOpen() {
      if (!rankModalOpen) return;
      const m = document.getElementById('rankModal');
      if (!m || m.classList.contains('hidden')) { rankModalOpen = false; return; }
      host.showRankModal('초성 퀴즈 — 전체 순위', fullRankingHtml());
    }

    function showPodium() {
      if (podiumShown) return;
      podiumShown = true;
      const res = (g && g.results) ? g.results : ((g && g.ranking) ? g.ranking : []);
      const top = res.slice(0, 3).map((r, i) => ({
        rank: i + 1, name: (r.isSim ? '[연습] ' : '') + r.nickname, color: r.color,
        detail: `${r.score}점 · 정답 ${r.correctCount || 0}개`
      }));
      ui.innerHTML = U.podiumHtml({
        title: '초성 퀴즈 최종 결과',
        subtitle: `전체 ${(g && g.questionsPlayed) || 0}문제 완료 · 1등 100점 · 누적 점수 순위`,
        top, fullLabel: '전체 순위 보기'
      });
      const btn = ui.querySelector('[data-podium-full]');
      if (btn) btn.onclick = openFullRanking;
      q = {};
      Q.sfx.win();
    }

    function serverNow() { return Date.now() + clockOffset; }
    function remainingMs() {
      if (!g) return 0;
      if (g.status === 'paused') return Math.max(0, g.remainingMs || 0);
      if (g.status !== 'open') return 0;
      if (tickBase && (!g.round || tickBase.round === g.round) && Date.now() - tickBase.at < 1500) {
        return Math.max(0, tickBase.remainingMs - (Date.now() - tickBase.at));
      }
      if (g.endsAt) return Math.max(0, g.endsAt - serverNow());
      return 0;
    }

    function applyState(s) {
      state = s; g = s && s.game;
      if (!g || g.id !== 'chosung') return;
      clockOffset = (s.serverNow || Date.now()) - Date.now();

      if (s.phase === 'lobby' && g.status === 'ready') {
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
        lastRound = g.round; feed = []; lastSec = -1; tickBase = null;
        if (q.feed) q.feed.innerHTML = '';
        if (q.reveal) { q.reveal.style.display = 'none'; q.reveal.innerHTML = ''; }
      }
      if (q.tiles && q.tiles.dataset.ch !== String(g.chosung || '')) renderTiles(g.chosung);

      q.r.textContent = g.isCustom ? '직접 출제' : (g.questionNo > 0 ? `문제 ${g.questionNo} / ${g.totalQuestions}` : 'READY');
      q.genre.textContent = g.genreName || '—';
      q.diff.textContent = `난이도 ${g.difficultyName || '-'}`;
      q.diff.className = 'cs-chip diff d-' + diffClass(g.difficultyName);

      // 힌트는 공개된 뒤에만 표시
      q.hint.innerHTML = (g.hintRevealed && g.hint) ? `${Q.icon('hint')} 힌트: ${esc(g.hint)}` : '';
      q.hint.classList.toggle('hidden', !(g.hintRevealed && g.hint));

      // 상태 배너 (제출 마감 / 일시정지)
      if (g.status === 'closed') {
        q.banner.className = 'cs-banner closed';
        q.banner.textContent = '시간 종료 · 제출 마감';
      } else if (g.status === 'paused') {
        q.banner.className = 'cs-banner paused';
        q.banner.textContent = `일시정지 중 · ${Math.ceil((g.remainingMs || 0) / 1000)}초 남음`;
      } else {
        q.banner.className = 'cs-banner hidden';
        q.banner.textContent = '';
      }
      if (q.liveChip) {
        if (g.status === 'open') { q.liveChip.className = 'live-chip'; q.liveChip.textContent = 'LIVE'; }
        else if (g.status === 'paused') { q.liveChip.className = 'live-chip paused'; q.liveChip.textContent = 'PAUSED'; }
        else if (g.status === 'closed' || g.status === 'revealed') { q.liveChip.className = 'live-chip closed'; q.liveChip.textContent = g.status === 'closed' ? 'CLOSED' : 'REVEAL'; }
        else { q.liveChip.className = 'live-chip idle'; q.liveChip.textContent = 'READY'; }
      }

      if (g.status === 'revealed') {
        q.reveal.style.display = 'block';
        const winners = g.winners || [];
        const wHtml = winners.length
          ? `<div class="cs-winners">${winners.slice(0, 4).map((w, i) => `${i + 1}등 ${esc(w.nickname)} <span class="cs-w-time">${fmtSec(w.elapsedMs)} · +${w.points}점</span>`).join(' &nbsp;·&nbsp; ')}</div>`
          : '<div class="cs-no-win">정답자가 없습니다</div>';
        const aliases = (g.aliases && g.aliases.length) ? `<div class="cs-alias">인정 답안: ${esc(g.aliases.join(', '))}</div>` : '';
        q.reveal.innerHTML = `<div class="label">정답은</div><div class="answer">${esc(g.answer || (g.answers || []).join(' / '))}</div>${aliases}${wHtml}`;
      } else {
        q.reveal.style.display = 'none';
      }
      renderRank();
      refreshRankModalIfOpen();
    }

    function loop() {
      raf = requestAnimationFrame(loop);
      if (!g || !q.bar || mode !== 'stage' || podiumShown) return;
      if (g.status !== 'open' && g.status !== 'paused') {
        if (q.bar) q.bar.style.width = '0%';
        setRing(0);
        if (q.ringWrap) { q.ringWrap.classList.remove('low'); q.ringWrap.classList.remove('crit'); }
        if (q.tnum && g.status === 'closed') { q.tnum.textContent = '0'; q.tnum.classList.add('low'); }
        return;
      }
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
      if (g.status === 'open') {
        const sec = Math.ceil(left / 1000);
        if (frac < 0.35 && sec !== lastSec && sec > 0) { lastSec = sec; Q.sfx.tick(); }
      }
    }
    raf = requestAnimationFrame(loop);

    return {
      update: applyState,
      tick(frame) {
        if (!frame || frame.t !== 'chosung') return;
        if (frame.remainingMs != null && frame.status === 'open') {
          tickBase = { remainingMs: frame.remainingMs, at: Date.now(), round: frame.round };
        }
      },
      event(name, data) {
        if (name === 'chosung:ask' && data) {
          feed = []; lastSec = -1; tickBase = null;
          if (q.feed) q.feed.innerHTML = '';
          if (q.reveal) { q.reveal.style.display = 'none'; q.reveal.innerHTML = ''; }
          if (q.banner) { q.banner.className = 'cs-banner hidden'; q.banner.textContent = ''; }
          if (q.hint) { q.hint.textContent = ''; q.hint.classList.add('hidden'); }
          if (mode === 'stage') {
            if (q.tiles) renderTiles(data.chosung);
            if (q.r) q.r.textContent = `문제 ${data.questionNo || data.round} / ${data.totalQuestions || 0}`;
            if (q.genre) q.genre.textContent = data.genreName || '—';
            if (q.diff) { q.diff.textContent = `난이도 ${data.difficultyName || '-'}`; q.diff.className = 'cs-chip diff d-' + diffClass(data.difficultyName); }
          }
        }
        if (name === 'chosung:correct' && data) {
          feed.push(data);
          if (feed.length > 12) feed.shift();
          scheduleFeed();
          Q.sfx.correct();
        }
        if (name === 'chosung:hint' && data) {
          if (q.hint) { q.hint.innerHTML = `${Q.icon('hint')} 힌트: ${esc(data.hint || '')}`; q.hint.classList.remove('hidden'); }
          Q.sfx.tick();
        }
        if (name === 'chosung:close') {
          if (q.banner) { q.banner.className = 'cs-banner closed'; q.banner.textContent = '시간 종료 · 제출 마감'; }
          Q.sfx.tick();
        }
        if (name === 'chosung:pause' && data) {
          if (q.banner) { q.banner.className = 'cs-banner paused'; q.banner.textContent = `일시정지 중 · ${Math.ceil((data.remainingMs || 0) / 1000)}초 남음`; }
        }
        if (name === 'chosung:resume') {
          if (q.banner) { q.banner.className = 'cs-banner hidden'; q.banner.textContent = ''; }
          tickBase = null;
        }
        if (name === 'chosung:reveal') { Q.sfx.win(); }
        if (name === 'chosung:finish') { Q.sfx.win(); }
      },
      destroy() {
        cancelAnimationFrame(raf);
        if (feedTimer) clearTimeout(feedTimer);
        ui.remove();
      }
    };
  };
})();
