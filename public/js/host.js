/* ═══════════ QR 레크리에이션 — Host client (admin + stage display) ═══════════ */
(function () {
  'use strict';

  const Q = window.QRR, U = Q.utils, esc = U.escapeHtml;
  const $ = (id) => document.getElementById(id);
  const HOST_KEY = (() => { try { return new URLSearchParams(location.search).get('key') || ''; } catch (e) { return ''; } })();
  const socket = io('/host', HOST_KEY ? { auth: { key: HOST_KEY }, query: { key: HOST_KEY } } : undefined);
  let state = null;
  let stage = null, stageId = null;
  let controlsGameId = null;
  let dmLane = 0;
  let oxTally = { O: 0, X: 0, answered: 0 };
  let colorAnsweredLive = 0;
  let snowAliveLive = null;
  let csFeed = [];
  let csFeedRound = -1;

  const els = {};

  /* ─────────── Host API handed to stage renderers ─────────── */
  const hostApi = {
    send(type, payload) { socket.emit('host:action', { type, payload: payload || {} }); },
    getState() { return state; },
    showRankModal,
    toast: showToast,
    sfx: Q.sfx
  };

  /* ─────────── Helpers ─────────── */
  function showToast(msg, kind) {
    if (!msg) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    els.toastWrap.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }
  function setValIfNotFocused(id, val) {
    const el = $(id);
    if (el && document.activeElement !== el && el.value !== String(val)) el.value = val;
  }
  function showRankModal(title, htmlBody) {
    $('rankTitle').textContent = title || '전체 순위';
    $('rankBody').innerHTML = htmlBody || '';
    $('rankModal').classList.remove('hidden');
  }
  function closeModal(id) { $(id).classList.add('hidden'); }

  /* ─────────── Build game grid ─────────── */
  function buildGameGrid() {
    els.gameGrid.innerHTML = Q.GAMES.map((g) =>
      `<button type="button" class="game-btn" data-id="${g.id}" title="${esc(g.desc)}"><span class="gb-emoji">${Q.gameIcon(g.id)}</span><span class="gb-name">${esc(g.name)}</span></button>`
    ).join('');
    els.gameGrid.querySelectorAll('.game-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state) return;
        socket.emit('host:settings', { game: btn.dataset.id });
      });
    });
  }

  /* ─────────── Bind global controls ─────────── */
  function bindControls() {
    els.startBtn.addEventListener('click', () => socket.emit('host:start'));
    els.pauseBtn.addEventListener('click', () => socket.emit('host:pause'));
    els.resetBtn.addEventListener('click', () => socket.emit('host:reset'));
    els.scoreResetBtn.addEventListener('click', () => { if (confirm('모든 참가자의 점수를 0으로 초기화할까요?')) socket.emit('host:scoreReset'); });
    els.participantsClearBtn.addEventListener('click', () => { if (confirm('입장한 참가자를 모두 내보낼까요? (참가자는 다시 입장할 수 있습니다)')) socket.emit('host:participantsClear'); });

    // 연습 모드 — 가상 관객 추가/비우기 (/host 인증 소켓 전용)
    document.querySelectorAll('[data-sim-add]').forEach((b) => {
      b.addEventListener('click', () => {
        const n = parseInt(b.dataset.simAdd, 10);
        if (isFinite(n) && n > 0) socket.emit('host:simAdd', { count: n });
      });
    });
    if (els.simClearBtn) els.simClearBtn.addEventListener('click', () => socket.emit('host:simClear'));

    document.querySelectorAll('#teamModeSeg button').forEach((b) => {
      b.addEventListener('click', () => socket.emit('host:settings', { teamMode: b.dataset.team === 'true' }));
    });
    document.querySelectorAll('#difficultySeg button').forEach((b) => {
      b.addEventListener('click', () => socket.emit('host:settings', { difficulty: b.dataset.diff }));
    });
    const numBind = (id, key) => {
      const el = $(id);
      el.addEventListener('change', () => {
        const v = parseInt(el.value, 10);
        if (isFinite(v)) socket.emit('host:settings', { [key]: v });
      });
    };
    numBind('participantCount', 'participantCount');
    numBind('teamCount', 'teamCount');
    numBind('drawCount', 'drawCount');
    numBind('prizeCount', 'prizeCount');
    $('drawMode').addEventListener('change', () => socket.emit('host:settings', { drawMode: $('drawMode').value }));
    let nameTimer = null;
    $('namesPool').addEventListener('input', () => {
      clearTimeout(nameTimer);
      nameTimer = setTimeout(() => socket.emit('host:settings', { namesPool: $('namesPool').value }), 800);
    });

    // QR modal
    $('qrBtn').addEventListener('click', openQr);
    $('qrCopyBtn').addEventListener('click', () => {
      const url = location.origin + '/play';
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => showToast('참여 주소를 복사했습니다!')).catch(() => {});
      else showToast(url);
    });
    $('qrDownloadBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.download = 'qr-recreation-play.png';
      a.href = $('qrCanvas').toDataURL('image/png');
      a.click();
    });
    // Fullscreen
    $('fullBtn').addEventListener('click', () => {
      if (!document.fullscreenElement) els.stageWrap.requestFullscreen().catch(() => showToast('전체화면을 사용할 수 없습니다.', 'warn'));
      else document.exitFullscreen();
    });
    document.addEventListener('fullscreenchange', () => {
      $('fullBtn').innerHTML = Q.icon(document.fullscreenElement ? 'minimize' : 'fullscreen') + '<span>' + (document.fullscreenElement ? '전체화면 종료' : '무대 전체화면') + '</span>';
    });
    // Modal close
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
    [els.qrModal, els.rankModal].forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); }));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal('qrModal'); closeModal('rankModal'); }
    });
  }

  function openQr() {
    const url = location.origin + '/play';
    $('qrUrlText').textContent = url;
    const size = Math.max(260, Math.min(340, Math.floor(window.innerWidth * 0.62)));
    try {
      window.QRRQR.renderCanvas($('qrCanvas'), url, {
        size, ec: 'M', quiet: 4,
        palette: ['#1e293b', '#3730a3', '#5b21b6'],
        dark: '#0b1020', light: '#ffffff', radius: 0.22, inset: 0.03
      });
    } catch (err) {
      showToast('QR 생성 실패: ' + err.message, 'error');
    }
    $('qrJoinCount').textContent = `현재 참가자 ${state ? state.participants.length : 0}명`;
    $('qrModal').classList.remove('hidden');
  }

  /* ─────────── Danmaku overlay ─────────── */
  function spawnDanmaku(item) {
    if (!item) return;
    const layer = els.danmakuLayer;
    const el = document.createElement('div');
    el.className = 'dm-item';
    el.innerHTML = `<span class="dm-nick" style="color:${esc(item.color || '#fff')}">${esc(item.nickname)}</span><span class="dm-text">${esc(item.text)}</span>`;
    const width = layer.clientWidth || 1000;
    el.style.fontSize = Math.max(16, Math.round(width / 1600 * 40)) + 'px';
    el.style.top = (4 + (dmLane % 5) * 9.5) + '%';
    dmLane++;
    el.style.setProperty('--dm-w', (width + 260) + 'px');
    el.style.animationDuration = (7.5 + Math.random() * 3).toFixed(1) + 's';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 11500);
    while (layer.children.length > 26) layer.firstElementChild.remove();
  }

  /* ─────────── Game-specific control panels ─────────── */
  function rebuildRacerSelect(root, g, id) {
    const sel = root.querySelector('#' + id);
    if (!sel || !g.racers) return;
    const sig = g.racers.map((r) => r.id + '|' + r.name).join(',');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const prev = sel.value;
    sel.innerHTML = g.racers.map((r) => `<option value="${esc(r.id)}">${r.isTeam ? '[팀] ' : (r.isBot ? '[AI] ' : '')}${esc(r.name)}</option>`).join('');
    if (prev && g.racers.some((r) => r.id === prev)) sel.value = prev;
  }
  function remainSec(endsAt) { return Math.max(0, (endsAt - Date.now()) / 1000).toFixed(1); }
  function fmtClock(ms) { const s = Math.max(0, ms) / 1000; return s.toFixed(1) + '초'; }

  const GAME_PANELS = {
    rowing: {
      build() {
        return `
          <div class="gc-row">
            <select id="gcRacerSel" class="gc-select"></select>
            <button class="btn primary" data-act="row">${Q.icon('rowing')} 호스트 젓기</button>
          </div>
          <div class="gc-row"><button class="btn danger" data-act="end">${Q.icon('racing')} 레이스 종료</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">관객은 <b>/play</b> 화면을 계속 두드려 젓습니다. 최고 속도가 제한되어 아무리 빨리 눌러도 100m에 약 27~30초가 걸립니다. 출발 5초 후 <b>TOP 5 줌인 카메라</b>로 전환되고, 완주하면 시상대와 <b>전체 순위 보기</b>가 나타납니다.</div>`;
      },
      bind(root) {
        root.querySelector('[data-act="row"]').onclick = () => {
          const sel = root.querySelector('#gcRacerSel');
          hostApi.send('row', { racerId: sel ? sel.value : undefined });
        };
        root.querySelector('[data-act="end"]').onclick = () => hostApi.send('end', {});
      },
      update(root, g) {
        rebuildRacerSelect(root, g, 'gcRacerSel');
        const s = root.querySelector('#gcStatus');
        const n = g.racers ? g.racers.length : 0;
        let txt;
        if (g.status === 'ready') txt = `준비 완료 — 배 ${n}척 · 참가자/팀이 [▶ 시작]을 기다리는 중`;
        else if (g.status === 'countdown') txt = `카운트다운… 곧 출발합니다! (배 ${n}척)`;
        else if (g.status === 'racing') txt = `레이스 중 · ⏱ ${fmtClock(g.elapsed)} · ${g.zoom ? '📹 TOP 5 줌인' : '전체 시점'} · 최고 속도 ${g.maxV.toFixed(2)} m/s (100m ≈ ${(100 / g.maxV).toFixed(1)}초)`;
        else if (g.results) txt = `🏁 완주! 1위 ${g.results[0].name} — ${U.formatTime(g.results[0].finishTime)}`;
        else txt = '대기 중';
        if (s) s.textContent = txt;
      }
    },
    kart: {
      build() {
        return `
          <div class="gc-row">
            <select id="gcRacerSel" class="gc-select"></select>
            <button class="btn primary" data-act="boost">${Q.icon('flame')} 호스트 부스트</button>
          </div>
          <div class="gc-row"><button class="btn danger" data-act="end">${Q.icon('racing')} 레이스 종료</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">관객은 <b>/play</b> 화면을 두드려 부스트합니다. 3랩(300m)을 돌면 완주! 팀전에서는 팀원들의 탭이 합산됩니다.</div>`;
      },
      bind(root) {
        root.querySelector('[data-act="boost"]').onclick = () => {
          const sel = root.querySelector('#gcRacerSel');
          hostApi.send('boost', { racerId: sel ? sel.value : undefined });
        };
        root.querySelector('[data-act="end"]').onclick = () => hostApi.send('end', {});
      },
      update(root, g) {
        rebuildRacerSelect(root, g, 'gcRacerSel');
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'ready') txt = `준비 완료 — 카트 ${g.racers ? g.racers.length : 0}대 · 3랩 레이스`;
        else if (g.status === 'countdown') txt = '카운트다운… 곧 출발!';
        else if (g.status === 'racing') txt = `레이스 중 · ⏱ ${fmtClock(g.elapsed)} · ${g.laps}랩 · 완주 ${(g.racers || []).length}대 중`;
        else if (g.results) txt = `🏁 완주! 1위 ${g.results[0].name} — ${U.formatTime(g.results[0].finishTime)}`;
        else txt = '대기 중';
        if (s) s.textContent = txt;
      }
    },
    lotto: {
      build() {
        return `
          <div class="gc-row">
            <button class="btn primary" data-act="draw">${Q.icon('lotto')} 다음 공 뽑기</button>
            <button class="btn" data-act="auto">${Q.icon('reset')} 자동 추첨</button>
            <button class="btn danger" data-act="finish">${Q.icon('racing')} 추첨 종료</button>
          </div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">추첨 풀: <b>번호(1~참가자 수)</b> / <b>이름 목록</b> / <b>QR 참여자 닉네임</b> 중 선택. [▶ 시작]을 누르면 첫 공이 뽑히고, 4.3초 간격 자동 추첨도 가능합니다.</div>`;
      },
      bind(root) {
        root.querySelector('[data-act="draw"]').onclick = () => hostApi.send('lotto:draw', {});
        root.querySelector('[data-act="auto"]').onclick = () => hostApi.send('lotto:auto', {});
        root.querySelector('[data-act="finish"]').onclick = () => hostApi.send('lotto:finish', {});
      },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        const autoBtn = root.querySelector('[data-act="auto"]');
        if (autoBtn) autoBtn.innerHTML = g.auto ? Q.icon('pause') + ' 자동 추첨 끄기' : Q.icon('reset') + ' 자동 추첨';
        const drawnLabels = (g.drawn || []).map((d) => d.label).join(', ');
        let txt = `풀 ${g.poolSize}개 · 남음 ${g.remaining}개 · 뽑음 ${(g.drawn || []).length} / ${g.drawCount}`;
        if (g.status === 'ready') txt = `준비 완료 — ${txt}. [▶ 시작]을 누르면 추첨이 시작됩니다.`;
        else if (g.status === 'playing') txt = `🎲 추첨 중 — ${txt}${g.auto ? ' · 자동 ON' : ''}`;
        else if (g.status === 'finished') txt = `🏁 추첨 완료 — ${drawnLabels || '결과 없음'}`;
        if (g.poolNote) txt += `\n⚠ ${g.poolNote}`;
        if (g.poolPreview && g.poolPreview.length) txt += `\n풀 미리보기: ${g.poolPreview.join(', ')}${g.poolSize > 24 ? ' …' : ''}`;
        if (s) s.textContent = txt;
      }
    },
    ox: {
      build() {
        return `
          <div class="gc-grid3">
            <label><span class="gc-label">카테고리</span>
              <select class="gc-select" id="oxCategory">
                <option value="all">전체 (30문항)</option>
                <option value="nonsense">넌센스 (10)</option>
                <option value="history">역사 (10)</option>
                <option value="general">상식 (10)</option>
              </select>
            </label>
            <label><span class="gc-label">난이도 <em>하1·중2·상3점</em></span>
              <select class="gc-select" id="oxDifficulty">
                <option value="all">전체</option>
                <option value="하">하 (1점)</option>
                <option value="중">중 (2점)</option>
                <option value="상">상 (3점)</option>
              </select>
            </label>
            <label><span class="gc-label">순서</span>
              <select class="gc-select" id="oxShuffle">
                <option value="0">기본 순서</option>
                <option value="1">섞기</option>
              </select>
            </label>
          </div>
          <div class="gc-row" style="margin-top:8px;flex-wrap:wrap">
            <button class="btn green" data-act="start">${Q.icon('play')} 문제 시작</button>
            <button class="btn amber" data-act="reveal">${Q.icon('reveal')} 정답 공개</button>
            <button class="btn primary" data-act="next">${Q.icon('next')} 다음 문제</button>
            <button class="btn danger" data-act="reset">${Q.icon('reset')} 초기화</button>
          </div>
          <div class="gc-status" id="gcStatus"></div>
          <details class="ox-custom" style="margin-top:8px">
            <summary class="gc-label" style="cursor:pointer">직접 문제 출제 (선택)</summary>
            <label style="display:block;margin-top:6px"><span class="gc-label">문제</span><textarea class="gc-textarea" id="oxQuestion" rows="2" placeholder="예: 대한민국의 수도는 서울이다."></textarea></label>
            <div class="gc-grid2" style="margin-top:6px">
              <div><span class="gc-label">정답</span>
                <div class="gc-radio" id="oxAnswerRadio">
                  <button type="button" data-ans="O" class="ox-o active">${Q.icon('ox')} O</button>
                  <button type="button" data-ans="X" class="ox-x">${Q.icon('x')} X</button>
                </div>
              </div>
              <label><span class="gc-label">난이도(배점)</span>
                <select class="gc-select" id="oxCustomDiff">
                  <option value="하">하 (1점)</option>
                  <option value="중" selected>중 (2점)</option>
                  <option value="상">상 (3점)</option>
                </select>
              </label>
            </div>
            <label style="display:block;margin-top:6px"><span class="gc-label">해설</span><input class="gc-input" id="oxExplain" placeholder="간단한 정답 설명"></label>
            <div class="gc-row" style="margin-top:6px"><button class="btn" data-act="custom">${Q.icon('send')} 직접 출제 시작</button></div>
          </details>`;
      },
      bind(root) {
        const cat = root.querySelector('#oxCategory');
        const diff = root.querySelector('#oxDifficulty');
        const shuf = root.querySelector('#oxShuffle');
        if (cat) cat.onchange = () => socket.emit('host:settings', { oxCategory: cat.value });
        if (diff) diff.onchange = () => socket.emit('host:settings', { oxDifficulty: diff.value });
        if (shuf) shuf.onchange = () => socket.emit('host:settings', { oxShuffle: shuf.value === '1' });
        root.querySelector('[data-act="start"]').onclick = () => hostApi.send('ox:start', {});
        root.querySelector('[data-act="reveal"]').onclick = () => hostApi.send('ox:reveal', {});
        root.querySelector('[data-act="next"]').onclick = () => hostApi.send('ox:next', {});
        root.querySelector('[data-act="reset"]').onclick = () => hostApi.send('ox:reset', {});
        let ans = 'O';
        const radio = root.querySelector('#oxAnswerRadio');
        if (radio) {
          radio.querySelectorAll('button').forEach((b) => {
            b.onclick = () => {
              ans = b.dataset.ans;
              radio.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
            };
          });
        }
        root.querySelector('[data-act="custom"]').onclick = () => {
          const qEl = root.querySelector('#oxQuestion');
          const dEl = root.querySelector('#oxCustomDiff');
          const eEl = root.querySelector('#oxExplain');
          hostApi.send('ox:ask', {
            question: qEl ? qEl.value : '',
            answer: ans,
            difficulty: dEl ? dEl.value : '중',
            explain: eEl ? eEl.value : ''
          });
        };
      },
      update(root, g) {
        const st = state && state.settings ? state.settings : null;
        const cat = root.querySelector('#oxCategory');
        if (cat && st && document.activeElement !== cat) cat.value = st.oxCategory || 'all';
        const diff = root.querySelector('#oxDifficulty');
        if (diff && st && document.activeElement !== diff) diff.value = st.oxDifficulty || 'all';
        const shuf = root.querySelector('#oxShuffle');
        if (shuf && st && document.activeElement !== shuf) shuf.value = st.oxShuffle ? '1' : '0';
        const bStart = root.querySelector('[data-act="start"]');
        const bReveal = root.querySelector('[data-act="reveal"]');
        const bNext = root.querySelector('[data-act="next"]');
        if (bStart) bStart.disabled = g.status !== 'ready';
        if (bReveal) bReveal.disabled = g.status !== 'open';
        if (bNext) bNext.disabled = g.status === 'finished';
        const s = root.querySelector('#gcStatus');
        let txt;
        const badge = `[${g.categoryName || '-'} · ${g.difficulty || '-'} · ${g.points || 0}점]`;
        if (g.status === 'open') {
          const live = oxTally.answered || g.answered || 0;
          txt = `⏳ ${g.isCustom ? '직접 출제' : `${g.questionNo} / ${g.totalQuestions}번 문제`} ${badge} · 응답 ${live}명 (O ${oxTally.O} / X ${oxTally.X}) · 남은 시간 ${remainSec(g.endsAt)}초 / ${g.timeLimitMs / 1000}초`;
        } else if (g.status === 'revealed') {
          const t = g.tally || { O: 0, X: 0 };
          txt = `✅ 정답은 ${g.answer}! ${badge} · O ${t.O}명 / X ${t.X}명 · 정답 ${g.correctCount}명 (+${g.points}점) · 해설: ${g.explain || '—'} · [⏭ 다음 문제]를 누르세요.`;
        } else if (g.status === 'finished') {
          const top = state && state.participants && state.participants[0];
          txt = `🏁 퀴즈 종료! ${g.history ? g.history.length : 0}문제 완료 · 1위 ${top ? `${top.nickname} (${top.score}점)` : '—'}`;
        } else {
          txt = `준비 완료 — ${g.totalQuestions}문항 선택됨 (전체 ${g.bankTotal}문항) · 카테고리/난이도/순서를 고른 뒤 [▶ 문제 시작]을 누르세요. 문제당 10초 · 하 1점 / 중 2점 / 상 3점.`;
        }
        if (s) s.textContent = txt;
      }
    },
    chosung: {
      build() {
        return `
          <div class="gc-grid4">
            <label><span class="gc-label">장르</span>
              <select class="gc-select" id="csGenre">
                <option value="all">전체 (300문항)</option>
                <option value="food">음식 (60)</option>
                <option value="city">도시 (60)</option>
                <option value="movie">영화 (60)</option>
                <option value="country">나라 (60)</option>
                <option value="celebrity">연예인 (60)</option>
              </select>
            </label>
            <label><span class="gc-label">난이도</span>
              <select class="gc-select" id="csDifficulty">
                <option value="all">전체</option>
                <option value="easy">하 (20)</option>
                <option value="medium">중 (20)</option>
                <option value="hard">상 (20)</option>
              </select>
            </label>
            <label><span class="gc-label">순서</span>
              <select class="gc-select" id="csShuffle">
                <option value="0">기본 순서</option>
                <option value="1">섞기</option>
              </select>
            </label>
            <label><span class="gc-label">제한 시간(초) <em>기본 10</em></span>
              <input class="gc-input" id="csTimeSec" type="number" min="3" max="120" step="1" value="10">
            </label>
          </div>
          <div class="gc-row" style="margin-top:8px;flex-wrap:wrap">
            <button class="btn green" data-act="start">${Q.icon('play')} 문제 시작</button>
            <button class="btn amber" data-act="hint">${Q.icon('hint')} 힌트 공개</button>
            <button class="btn primary" data-act="pause">${Q.icon('pause')} 일시정지</button>
            <button class="btn amber" data-act="reveal">${Q.icon('reveal')} 정답 공개</button>
            <button class="btn primary" data-act="next">${Q.icon('next')} 다음 문제</button>
            <button class="btn danger" data-act="reset">${Q.icon('reset')} 초기화</button>
          </div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-feed" id="csFeed"></div>
          <details class="ox-custom" style="margin-top:8px">
            <summary class="gc-label" style="cursor:pointer">직접 문제 출제 (선택)</summary>
            <div class="gc-grid2" style="margin-top:6px">
              <label><span class="gc-label">초성</span><input class="gc-input" id="csChosung" placeholder="예: ㄷㅎㅁㄱ"></label>
              <label><span class="gc-label">정답 <em>쉼표로 여러 정답 허용</em></span><input class="gc-input" id="csAnswers" placeholder="예: 대한민국"></label>
            </div>
            <label style="display:block;margin-top:6px"><span class="gc-label">힌트</span><input class="gc-input" id="csHint" placeholder="예: 우리나라의 정식 명칭"></label>
            <div class="gc-row" style="margin-top:6px"><button class="btn" data-act="ask">${Q.icon('send')} 직접 출제 시작</button></div>
          </details>`;
      },
      bind(root) {
        const genre = root.querySelector('#csGenre');
        const diff = root.querySelector('#csDifficulty');
        const shuf = root.querySelector('#csShuffle');
        const timeEl = root.querySelector('#csTimeSec');
        if (genre) genre.onchange = () => socket.emit('host:settings', { csGenre: genre.value });
        if (diff) diff.onchange = () => socket.emit('host:settings', { csDifficulty: diff.value });
        if (shuf) shuf.onchange = () => socket.emit('host:settings', { csShuffle: shuf.value === '1' });
        if (timeEl) timeEl.onchange = () => {
          const v = parseInt(timeEl.value, 10);
          if (isFinite(v)) socket.emit('host:settings', { csTimeSec: Math.max(3, Math.min(120, v)) });
        };
        root.querySelector('[data-act="start"]').onclick = () => hostApi.send('chosung:start', {});
        root.querySelector('[data-act="hint"]').onclick = () => hostApi.send('chosung:hint', {});
        root.querySelector('[data-act="pause"]').onclick = () => {
          const cur = state && state.game ? state.game.status : '';
          hostApi.send(cur === 'paused' ? 'chosung:resume' : 'chosung:pause', {});
        };
        root.querySelector('[data-act="reveal"]').onclick = () => hostApi.send('chosung:reveal', {});
        root.querySelector('[data-act="next"]').onclick = () => hostApi.send('chosung:next', {});
        root.querySelector('[data-act="reset"]').onclick = () => {
          if (confirm('초성 퀴즈를 초기화할까요? 누적 점수와 출제 기록이 모두 지워집니다.')) hostApi.send('chosung:reset', {});
        };
        root.querySelector('[data-act="ask"]').onclick = () => {
          const t = root.querySelector('#csTimeSec');
          const timeVal = t ? parseInt(t.value, 10) : NaN;
          hostApi.send('chosung:ask', {
            chosung: $('csChosung') ? $('csChosung').value : '',
            answers: $('csAnswers') ? $('csAnswers').value : '',
            hint: $('csHint') ? $('csHint').value : '',
            timeLimitSec: isFinite(timeVal) ? timeVal : 0
          });
        };
      },
      update(root, g) {
        const st = state && state.settings ? state.settings : null;
        const genre = root.querySelector('#csGenre');
        if (genre && st && document.activeElement !== genre) genre.value = st.csGenre || 'all';
        const diff = root.querySelector('#csDifficulty');
        if (diff && st && document.activeElement !== diff) diff.value = st.csDifficulty || 'all';
        const shuf = root.querySelector('#csShuffle');
        if (shuf && st && document.activeElement !== shuf) shuf.value = st.csShuffle ? '1' : '0';
        const timeEl = root.querySelector('#csTimeSec');
        if (timeEl && st && document.activeElement !== timeEl) {
          const want = String(st.csTimeSec || 10);
          if (timeEl.value !== want) timeEl.value = want;
        }
        const active = g.status === 'open' || g.status === 'closed' || g.status === 'paused';
        const bStart = root.querySelector('[data-act="start"]');
        const bHint = root.querySelector('[data-act="hint"]');
        const bPause = root.querySelector('[data-act="pause"]');
        const bReveal = root.querySelector('[data-act="reveal"]');
        const bNext = root.querySelector('[data-act="next"]');
        if (bStart) bStart.disabled = g.status !== 'ready';
        if (bHint) bHint.disabled = !active || !g.hint || g.hintRevealed;
        if (bReveal) bReveal.disabled = !active;
        if (bNext) bNext.disabled = g.status === 'finished';
        if (bPause) {
          bPause.disabled = !(g.status === 'open' || g.status === 'paused');
          bPause.innerHTML = g.status === 'paused' ? Q.icon('play') + ' 재개' : Q.icon('pause') + ' 일시정지';
        }
        const s = root.querySelector('#gcStatus');
        if (s) {
          const qb = g.isCustom ? '직접 출제' : `문제 ${g.questionNo || 0} / ${g.totalQuestions || 0}`;
          const badge = `[${g.genreName || '-'} · ${g.difficultyName || '-'}]`;
          const filterLine = `필터 ${g.filterGenreName || '전체 장르'} · ${g.filterDifficultyName || '전체 난이도'} (남음 ${g.filterRemaining != null ? g.filterRemaining : '-'}/${g.filterTotal != null ? g.filterTotal : '-'}문항 · 전체 진행 ${g.questionsPlayed || 0}문제)`;
          const rule = '점수: 1등 100점 · 순위별 -1점 (최소 10점) · 누적 합산';
          let txt;
          if (g.status === 'open') {
            txt = `⏳ ${qb} ${badge} · 정답자 ${g.totalCorrect || 0}명 · 남은 시간 ${remainSec(g.endsAt)}초 / ${g.timeLimitMs / 1000}초 · ${rule}`;
          } else if (g.status === 'paused') {
            txt = `⏸ 일시정지 중 — 남은 시간 ${((g.remainingMs || 0) / 1000).toFixed(1)}초 · ${qb} ${badge} · 정답자 ${g.totalCorrect || 0}명 · [▶ 재개]를 누르면 이어서 진행됩니다. · ${rule}`;
          } else if (g.status === 'closed') {
            txt = `⏰ 제출 마감 (시간 종료) · ${qb} ${badge} · 정답자 ${g.totalCorrect || 0}명 · [💡 힌트 공개] · [📢 정답 공개] · [⏭ 다음 문제] 중 선택하세요. · ${rule}`;
          } else if (g.status === 'revealed') {
            const ali = (g.aliases && g.aliases.length) ? ` (인정: ${g.aliases.join(', ')})` : '';
            txt = `✅ 정답: ${g.answer || (g.answers || []).join(' / ')}${ali} · ${qb} ${badge} · 정답자 ${g.totalCorrect || 0}명 · 힌트: ${g.hint || '—'} · [⏭ 다음 문제]를 누르세요.`;
          } else if (g.status === 'finished') {
            const top = g.ranking && g.ranking[0];
            txt = `🏁 초성 퀴즈 종료! 전체 ${g.questionsPlayed || 0}문제 진행 · 1위 ${top ? `${top.nickname} (${top.score}점 · 정답 ${top.correctCount}개)` : '—'} · 다른 장르·난이도를 고르면 이어서 출제할 수 있습니다. (🔄 초기화는 누적 점수·기록 삭제)`;
          } else {
            txt = `준비 완료 — ${filterLine} · 제한 ${g.timeLimitMs / 1000}초(기본 10초) · [▶ 문제 시작]을 누르세요. 문제가 출제되면 10초 뒤 제출이 자동 마감됩니다. · ${rule}`;
          }
          s.textContent = txt + (g.status === 'ready' ? '' : `\n${filterLine}`);
        }
        const feed = root.querySelector('#csFeed');
        if (feed) {
          if (g.round !== csFeedRound) { csFeedRound = g.round; csFeed = []; }
          const items = csFeed.slice(-8).map((x) =>
            x.type === 'correct'
              ? `<div>🎉 ${x.rank}등 <b>${esc(x.nickname)}</b> · ${((x.elapsedMs || 0) / 1000).toFixed(2)}초 → ${esc(x.answer)} (+${x.points}점)</div>`
              : `<div class="wrong">❌ ${esc(x.nickname)}: ${esc(x.text)}</div>`
          ).join('');
          feed.innerHTML = items;
          feed.scrollTop = feed.scrollHeight;
        }
      }
    },
    balloon: {
      build() {
        return `
          <div class="gc-row">
            <button class="btn primary" data-act="popHost">${Q.icon('balloon')} 호스트가 풍선 터뜨리기</button>
            <button class="btn danger" data-act="end">${Q.icon('racing')} 게임 종료</button>
          </div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">관객은 <b>/play</b> 화면을 두드려 풍선을 터뜨립니다. 목표 풍선 수는 참가자 수 × 2 (10~200개). 무대의 풍선을 직접 클릭해도 터집니다!</div>`;
      },
      bind(root) {
        root.querySelector('[data-act="popHost"]').onclick = () => hostApi.send('balloon:popHost', {});
        root.querySelector('[data-act="end"]').onclick = () => hostApi.send('balloon:end', {});
      },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'playing') txt = `🎈 터뜨린 풍선 ${g.popped} / ${g.total} · 남음 ${Math.max(0, g.total - g.popped)}개 · 터질 때마다 +${g.points}점 · 선두: ${(g.top || []).slice(0, 3).map((t) => `${t.nickname}(${t.count})`).join(', ') || '아직 없음'}`;
        else if (g.status === 'finished') txt = `🏁 종료! 1위 ${g.results && g.results[0] ? `${g.results[0].nickname} (${g.results[0].count}개)` : '—'}`;
        else txt = `준비 완료 — 풍선 ${g.total || '?'}개 목표. [▶ 시작]을 누르세요.`;
        if (s) s.textContent = txt;
      }
    },
    ten: {
      build() {
        return `
          <div class="gc-row"><button class="btn primary" data-act="finish">${Q.icon('reveal')} 결과 발표</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">관객은 /play에서 <b>눈을 감고 [시작]</b> → 마음속으로 10초를 세다가 <b>[멈춤]</b>을 누릅니다. 화면에 시간이 표시되지 않아요! 오차가 적을수록 높은 점수. 모두 멈추면 자동 종료됩니다.</div>`;
      },
      bind(root) {
        root.querySelector('[data-act="finish"]').onclick = () => hostApi.send('ten:finish', {});
      },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'playing') txt = `🙈 진행 중 — 시작한 사람 ${g.counting}명 · 멈춘 사람 ${g.stopped}명 / 전체 ${g.totalPlayers}명 · 목표 ${(g.targetMs / 1000).toFixed(0)}.00초`;
        else if (g.status === 'finished') txt = `🏁 결과 발표! 1위 ${g.results && g.results[0] ? `${g.results[0].nickname} (${U.formatTime(g.results[0].elapsedMs)}, 오차 ${g.results[0].diffMs}ms)` : '기록 없음'}`;
        else txt = '준비 완료 — [▶ 시작]을 누르면 관객의 눈 감기 타이머가 열립니다.';
        if (s) s.textContent = txt;
      }
    },
    color: {
      build() {
        return `
          <div class="gc-row"><button class="btn danger" data-act="end">${Q.icon('racing')} 지금 종료</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">라운드마다 무대에 <b>색깔 이름</b>이 다른 색 글씨로 표시됩니다. 관객은 <b>글자의 뜻(=색깔)</b>에 맞는 버튼을 빨리 누릅니다. 개인전은 틀리면 탈락, 단체전은 정답자마다 팀 점수! 라운드 간격은 자동 진행됩니다.</div>`;
      },
      bind(root) { root.querySelector('[data-act="end"]').onclick = () => hostApi.send('color:end', {}); },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'round') txt = `🌈 라운드 ${g.round}/${g.maxRounds} · 정답 색: ${g.target || '-'} · 남은 시간 ${remainSec(g.deadline)}초 · 응답 ${Math.max(g.answered || 0, colorAnsweredLive)}명 · 생존 ${g.aliveCount}명`;
        else if (g.status === 'intermission') txt = g.roundResults ? `라운드 ${g.roundResults.round} 결과 — 정답 ${g.roundResults.target} · 정답 ${g.roundResults.correct}명 / 탈락 ${g.roundResults.wrong}명 · 생존 ${g.roundResults.aliveCount}명`
          : `준비 중… 곧 라운드 1이 시작됩니다 · 생존 ${g.aliveCount}명`;
        else if (g.status === 'finished') txt = `🏁 종료! 1위 ${g.results && g.results[0] ? `${g.results[0].nickname} (${g.results[0].score}점${g.results[0].survived ? ', 생존' : ''})` : '—'}`;
        else txt = `준비 완료 — 색깔 ${(g.activeColors || []).length}개 · 라운드 제한 ${g.winMs / 1000}초 · 최대 ${g.maxRounds}라운드. [▶ 시작]을 누르세요.`;
        if (s) s.textContent = txt;
      }
    },
    racing: {
      build() {
        return `
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">[▶ 시작]을 누르면 후보 중에서 <b>당첨자(경품 당첨자 수만큼)</b>가 무작위로 선발되어 트랙을 달립니다. 같은 후보는 다시 뽑히지 않으며, [▶ 시작]을 다시 누르면 남은 후보로 다음 회차가 시작됩니다.</div>`;
      },
      bind() {},
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt = `후보 ${g.poolSize}명 · 남음 ${g.remaining}명 · 회차 ${g.round} · 회당 당첨 ${g.prizeCount}명`;
        if (g.status === 'ready') txt = `준비 완료 — ${txt}. [▶ 시작]을 누르세요!`;
        else if (g.status === 'running') txt = `🏇 달리는 중… ${txt}`;
        else if (g.status === 'finished') txt = `🏁 이번 회차 당첨: ${(g.winners || []).map((w) => w.label).join(', ')} (${txt})`;
        if (g.poolNote) txt += `\n⚠ ${g.poolNote}`;
        if (g.history && g.history.length) txt += `\n지난 당첨: ${g.history.slice(-5).map((h) => `[${h.round}회] ${h.winners.map((w) => w.label).join(', ')}`).join(' / ')}`;
        if (s) s.textContent = txt;
      }
    },
    dog: {
      build() {
        return `
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">[▶ 시작]을 누르면 정해진 시간(쉬움 8초 / 보통 6초 / 어려움 4초) 동안 관객이 <b>🐶 부르기</b> 버튼을 연타! 가장 많이 부른 사람에게 강아지가 달려갑니다. 끝나면 [▶ 시작]으로 다음 판을 진행하세요.</div>`;
      },
      bind() {},
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'calling') txt = `🐶 부르는 중! 남은 시간 ${remainSec(g.endsAt)}초 · 총 부르기 ${g.callTotal}회 · 선두: ${(g.top || []).map((t) => `${t.nickname}(${t.calls})`).join(', ') || '아직 없음'}`;
        else if (g.status === 'finished') txt = g.winner ? `🎉 [${g.round}판] ${g.winner.nickname} 님이 ${g.winner.calls}번 불러 강아지를 불렀습니다! (+100점)` : '🏁 아무도 부르지 않았어요…';
        else txt = '준비 완료 — [▶ 시작]을 누르면 강아지가 귀를 기울입니다.';
        if (s) s.textContent = txt;
      }
    },
    snow: {
      build() {
        return `
          <div class="gc-row"><button class="btn danger" data-act="end">${Q.icon('racing')} 눈싸움 종료</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">관객은 <b>/play</b>의 [❄️ 눈뭉치 던지기]로 상대 눈사람을 공격합니다. 눈사람 HP가 0이 되면 OUT! 마지막 1명(팀)이 남거나 제한 시간이 끝나면 종료됩니다.</div>`;
      },
      bind(root) { root.querySelector('[data-act="end"]').onclick = () => hostApi.send('snow:end', {}); },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'playing' || g.status === 'ending') {
          const total = (g.entities || []).length;
          const alive = snowAliveLive != null ? snowAliveLive : total;
          txt = `❄️ 눈싸움 중 · 경과 ${(g.elapsed / 1000).toFixed(0)}초 / ${Math.round(g.maxTime / 1000)}초 · 눈사람 ${total}명 중 생존 ${alive}명`;
        } else if (g.status === 'finished' && g.results) txt = `🏁 승자: ${g.results[0].name} (HP ${g.results[0].hp})`;
        else txt = `준비 완료 — 눈사람 ${(g.entities || []).length}명 · [▶ 시작]을 누르세요.`;
        if (s) s.textContent = txt;
      }
    },
    bowling: {
      build() {
        return `
          <div class="gc-row"><button class="btn danger" data-act="end">${Q.icon('racing')} 게임 종료</button></div>
          <div class="gc-status" id="gcStatus"></div>
          <div class="gc-hint">[▶ 시작]을 누르면 참가자 전원이 한 프레임(2번의 투구)을 차례로 굴립니다. 스트라이크·스페어로 10핀을 노려보세요!</div>`;
      },
      bind(root) { root.querySelector('[data-act="end"]').onclick = () => hostApi.send('bowling:end', {}); },
      update(root, g) {
        const s = root.querySelector('#gcStatus');
        let txt;
        if (g.status === 'rolling') txt = `🎳 투구 중… ${g.current ? `[${g.current.name}] ${g.current.roll}구` : '준비 중'} · 진행 ${g.progress.done}/${g.progress.total}`;
        else if (g.status === 'finished' && g.results) txt = `🏁 1위 ${g.results[0].name} — ${g.results[0].score}핀${g.results[0].strike ? ' (STRIKE!)' : ''}`;
        else txt = `준비 완료 — 참가자/팀 ${(g.players || []).length}명 · [▶ 시작]을 누르세요.`;
        if (s) s.textContent = txt;
      }
    }
  };

  function renderGameControls() {
    if (!state || !state.game) return;
    const g = state.game;
    const root = els.gameControls;
    if (controlsGameId !== g.id) {
      controlsGameId = g.id;
      const meta = Q.gameById(g.id);
      els.gamePanelTitle.innerHTML = `<span class="h3-title">${Q.gameIcon(g.id)}${esc(meta.name)} — 게임별 컨트롤</span>`;
      const panel = GAME_PANELS[g.id] || GAME_PANELS.rowing;
      root.innerHTML = panel.build();
      panel.bind(root);
    }
    const panel = GAME_PANELS[g.id] || GAME_PANELS.rowing;
    panel.update(root, g);
  }
  function refreshControls() {
    if (!state || !state.game) return;
    const panel = GAME_PANELS[state.game.id];
    if (panel) panel.update(els.gameControls, state.game);
  }

  /* ─────────── Render state-dependent UI ─────────── */
  function render() {
    if (!state) return;
    const st = state.settings, g = state.game;

    els.joinBadge.innerHTML = Q.icon('users') + `<span>참가자 ${state.participants.length}</span>`;
    els.participantCountBadge.textContent = `${state.participants.length}명`;
    $('qrJoinCount').textContent = `현재 참가자 ${state.participants.length}명`;
    renderPractice();

    els.gameGrid.querySelectorAll('.game-btn').forEach((b) => b.classList.toggle('active', b.dataset.id === st.game));

    document.querySelectorAll('#teamModeSeg button').forEach((b) => b.classList.toggle('active', (b.dataset.team === 'true') === st.teamMode));
    document.querySelectorAll('#difficultySeg button').forEach((b) => b.classList.toggle('active', b.dataset.diff === st.difficulty));
    setValIfNotFocused('participantCount', st.participantCount);
    setValIfNotFocused('teamCount', st.teamCount);
    setValIfNotFocused('drawCount', st.drawCount);
    setValIfNotFocused('prizeCount', st.prizeCount);
    if (document.activeElement !== $('drawMode')) $('drawMode').value = st.drawMode;
    setValIfNotFocused('namesPool', st.namesPool);
    $('namesField').classList.toggle('dim', st.drawMode !== 'names');

    const meta = Q.gameById(st.game);
    const badge = els.phaseBadge;
    badge.className = 'phase-badge ' + state.phase;
    if (state.phase === 'lobby') badge.textContent = '대기 중 (로비)';
    else if (state.phase === 'playing') badge.textContent = '▶ 진행 중';
    else if (state.phase === 'paused') badge.textContent = '⏸ 일시정지';
    else badge.textContent = '🏁 게임 종료';
    els.phaseDetail.innerHTML = Q.gameIcon(st.game) + ` ${esc(meta.name)} · ${st.teamMode ? '단체전 ' + st.teamCount + '팀' : '개인전'} · 난이도 ${Q.DIFFICULTIES.find((d) => d.id === st.difficulty).label}`;

    els.startBtn.disabled = state.phase === 'playing' || state.phase === 'paused';
    els.startBtn.innerHTML = Q.icon('play') + '<span>' + (state.phase === 'finished' ? '다시 시작' : '시작') + '</span>';
    els.pauseBtn.disabled = state.phase === 'lobby' || state.phase === 'finished';
    els.pauseBtn.innerHTML = Q.icon(state.phase === 'paused' ? 'play' : 'pause') + '<span>' + (state.phase === 'paused' ? '재개' : '일시정지') + '</span>';

    els.pauseOverlay.classList.toggle('hidden', state.phase !== 'paused');

    if (st.game !== stageId) switchStage(st.game);
    if (stage) { try { stage.update(state); } catch (e) { console.error('stage update error', e); } }

    renderGameControls();
    renderScoreboard();
    scheduleParticipantsRender();
  }

  function renderPractice() {
    const ps = state.participants || [];
    const sim = ps.filter((p) => p.isSim).length;
    const real = ps.filter((p) => !p.isSim && p.connected).length;
    const total = ps.length;
    if (els.practiceCounts) {
      els.practiceCounts.textContent = `실제 ${real} · 가상 ${sim}`;
      els.practiceCounts.classList.toggle('has-sim', sim > 0);
    }
    document.querySelectorAll('[data-sim-add]').forEach((b) => { b.disabled = total >= 1000; });
    if (els.simClearBtn) els.simClearBtn.disabled = sim === 0;
  }

  function renderScoreboard() {
    const top = state.participants.slice(0, 10);
    let html = '';
    if (top.length === 0) {
      html += '<div class="empty">아직 참가자가 없습니다.<br>QR 코드를 스캔해 참여하게 하세요!</div>';
    } else {
      html += '<div class="score-list">' + top.map((p, i) =>
        `<div class="score-row ${i === 0 ? 'top' : ''}${p.isSim ? ' sim' : ''}"><span class="rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span><span class="dot" style="background:${esc(p.color)}"></span>${p.isSim ? '<span class="tag-sim">연습</span>' : ''}<span class="nm">${esc(p.nickname)}${p.team ? ` <em>${p.team}팀</em>` : ''}</span><span class="pts">${p.score}</span></div>`
      ).join('') + '</div>';
    }
    if (state.settings.teamMode && state.teamScores && state.teamScores.length) {
      html += '<div class="sub-title">🚩 팀 점수</div><div class="score-list">' + state.teamScores.slice(0, 10).map((t, i) =>
        `<div class="score-row"><span class="rank">${i + 1}</span><span class="dot" style="background:${esc(t.color)}"></span><span class="nm">${esc(t.name)} <em>${t.count}명</em></span><span class="pts">${t.score}</span></div>`
      ).join('') + '</div>';
    }
    els.scoreboard.innerHTML = html;
  }

  function renderParticipants() {
    const ps = state.participants;
    if (ps.length === 0) {
      els.participantList.innerHTML = '<div class="empty">QR을 스캔한 관객이 여기에 표시됩니다.</div>';
      return;
    }
    // H7: 1,000명일 때 매 state마다 1,000행 innerHTML 재구성하지 않도록 최대 100명 + 나머지 수 표시
    const LIMIT = 100;
    const shown = ps.length > LIMIT ? ps.slice(0, LIMIT) : ps;
    let html = shown.map((p) =>
      `<div class="p-row${p.isSim ? ' sim' : ''}"><span class="dot" style="background:${esc(p.color)}"></span>${p.isSim ? '<span class="tag-sim">연습</span>' : ''}<span class="nm">${esc(p.nickname)}${p.team ? ` · ${p.team}팀` : ''}</span><span class="st ${p.isSim ? 'sim' : (p.connected ? 'on' : 'off')}">${p.isSim ? '가상' : (p.connected ? '● 접속' : '○ 오프라인')}</span></div>`
    ).join('');
    if (ps.length > LIMIT) html += `<div class="p-row muted">… 외 ${ps.length - LIMIT}명</div>`;
    els.participantList.innerHTML = html;
  }
  let participantsTimer = null;
  function scheduleParticipantsRender() {
    if (participantsTimer) return;
    participantsTimer = setTimeout(() => {
      participantsTimer = null;
      if (!state) return;
      try { renderParticipants(); } catch (e) { console.error('participants render error', e); }
    }, 400);
  }

  /* ─────────── Stage manager ─────────── */
  function switchStage(id) {
    if (stage) { try { stage.destroy(); } catch (e) { /* ignore */ } stage = null; }
    stageId = id;
    els.stage.innerHTML = '';
    const factory = Q.stages[id];
    if (!factory) {
      els.stage.innerHTML = '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:22px">무대 렌더러를 불러오는 중…</div>';
      return;
    }
    try { stage = factory(els.stage, hostApi); } catch (e) { console.error('stage mount error', e); stage = null; }
  }

  /* ─────────── Socket wiring ─────────── */
  function bindSocket() {
    socket.on('connect', () => {
      els.connBadge.className = 'badge ok';
      els.connBadge.textContent = '호스트 연결됨';
    });
    socket.on('disconnect', () => {
      els.connBadge.className = 'badge bad';
      els.connBadge.textContent = '연결 끊김 — 재연결 중…';
    });
    socket.on('state', (s) => {
      state = s;
      try { render(); } catch (e) { console.error('render error', e); }
    });
    socket.on('connect_error', (err) => {
      if (err && err.message) showToast('연결 실패: ' + err.message, 'error');
    });
    socket.on('tick:full', (frame) => {
      if (!frame) return;
      if (frame.t === 'snow' && frame.aliveCount != null) { snowAliveLive = frame.aliveCount; refreshControls(); }
      if (stage && stage.tick) { try { stage.tick(frame); } catch (e) { console.error('tick:full err', e); } }
    });
    socket.on('tick', (frame) => {
      if (!frame) return;
      if (frame.t === 'ox') {
        oxTally = { O: frame.O || 0, X: frame.X || 0, answered: frame.answered || (frame.O + frame.X) };
        refreshControls();
      } else if (frame.t === 'color') {
        colorAnsweredLive = frame.answered || 0;
        refreshControls();
      } else if (frame.t === 'dog' || frame.t === 'ten') {
        refreshControls();
      } else if (frame.t === 'chosung') {
        refreshControls();
      } else if (frame.t === 'snow') {
        if (frame.aliveCount != null) snowAliveLive = frame.aliveCount;
        else if (Array.isArray(frame.entities)) snowAliveLive = frame.entities.filter((e) => e[2] === 1).length;
        refreshControls();
      }
      if (stage && stage.tick) { try { stage.tick(frame); } catch (e) { console.error('tick err', e); } }
    });
    socket.on('event', (ev) => {
      if (!ev) return;
      if (ev.name === 'ox:ask') oxTally = { O: 0, X: 0, answered: 0 };
      if (ev.name === 'color:round') colorAnsweredLive = 0;
      if (ev.name === 'snow:finish' || ev.name === 'snow:start') snowAliveLive = null;
      if (ev.name === 'chosung:correct') { csFeed.push({ type: 'correct', ...ev.data }); if (csFeed.length > 60) csFeed.shift(); }
      if (ev.name === 'chosung:wrong') { csFeed.push({ type: 'wrong', ...ev.data }); if (csFeed.length > 60) csFeed.shift(); }
      if (ev.name === 'chosung:ask') { csFeed = []; csFeedRound = ev.data.round; refreshControls(); }
      if (ev.name === 'chosung:close' || ev.name === 'chosung:reveal' || ev.name === 'chosung:hint' || ev.name === 'chosung:pause' || ev.name === 'chosung:resume' || ev.name === 'chosung:finish') refreshControls();
      if (ev.name === 'ox:reveal' || ev.name === 'ox:ask' || ev.name === 'ox:finish' || ev.name === 'ten:result' || ev.name === 'dog:winner') refreshControls();
      if (stage && stage.event) { try { stage.event(ev.name, ev.data); } catch (e) { console.error('event err', e); } }
    });
    socket.on('danmaku', (item) => spawnDanmaku(item));
    socket.on('danmakuClear', () => { els.danmakuLayer.innerHTML = ''; });
    socket.on('toast', (t) => showToast(t.msg, t.kind));
  }

  /* ─────────── Init ─────────── */
  function init() {
    ['gameGrid', 'gameControls', 'gamePanelTitle', 'joinBadge', 'participantCountBadge', 'connBadge', 'qrBtn', 'fullBtn',
      'startBtn', 'pauseBtn', 'resetBtn', 'scoreResetBtn', 'participantsClearBtn', 'phaseBadge', 'phaseDetail', 'scoreboard',
      'participantList', 'stageWrap', 'stage', 'danmakuLayer', 'pauseOverlay', 'qrModal', 'qrCanvas', 'qrUrlText', 'qrCopyBtn',
      'qrDownloadBtn', 'qrJoinCount', 'rankModal', 'rankTitle', 'rankBody', 'toastWrap', 'namesField',
      'practiceCounts', 'simClearBtn'].forEach((id) => { els[id] = $(id); });
    // DOM 무대(OX·초성·10초 등)도 캔버스 무대처럼 #stage 너비에 맞춰 --su 스케일을 따른다.
    const updateStageScale = () => {
      const w = els.stage && els.stage.clientWidth ? els.stage.clientWidth : 0;
      if (w > 0) {
        const su = Math.max(0.34, Math.min(1.4, w / 1600));
        document.documentElement.style.setProperty('--su', su + 'px');
      }
    };
    updateStageScale();
    if (typeof ResizeObserver !== 'undefined') {
      try { new ResizeObserver(updateStageScale).observe(els.stage); } catch (e) { /* ignore */ }
    }
    window.addEventListener('resize', updateStageScale);
    buildGameGrid();
    bindControls();
    bindSocket();
    // Live clocks (countdown text in game panels)
    setInterval(() => { try { refreshControls(); } catch (e) { /* ignore */ } }, 250);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
