/* ═══════════ QR 레크리에이션 — Audience client (/play) ═══════════ */
(function () {
  'use strict';

  const Q = window.QRR, U = Q.utils, esc = U.escapeHtml;
  const $ = (id) => document.getElementById(id);
  const EMBLEM_SVG = '<svg viewBox="0 0 40 40" fill="none"><path d="M20 2.5 35.2 11.2v17.6L20 37.5 4.8 28.8V11.2L20 2.5Z" stroke="url(#eh1)" stroke-width="2"/><path d="M21.6 10.5 13 21.4h5.6L18.4 29.5 27 18.6h-5.6l.2-8.1Z" fill="url(#eh1)"/><defs><linearGradient id="eh1" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse"><stop stop-color="#00F0FF"/><stop offset="1" stop-color="#8B5CF6"/></linearGradient></defs></svg>';
  const socket = io('/play');
  const clientId = U.clientId();

  let state = null;
  let me = null;
  let lastSig = '';
  let refs = {};
  let curId = '';
  let connected = false;
  let dmLastSent = 0;
  let serverOffset = 0;

  const local = {
    oxChoice: null, csState: '', csMsg: '', csRoundRank: null, csRoundElapsed: null, csRoundPoints: 0,
    colorChoice: null, tenPhase: '',
    balloonPops: 0, dogCalls: 0, snowThrows: 0, lastRoll: null, dogWinner: null
  };

  function readStore(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  const storedNick = readStore('qrr-nick', '');

  /* ─────────── small helpers ─────────── */
  function toast(msg) {
    const w = $('pToast');
    const el = document.createElement('div');
    el.className = 'p-toast'; el.textContent = msg;
    w.appendChild(el);
    setTimeout(() => el.remove(), 2400);
    while (w.children.length > 3) w.firstElementChild.remove();
  }
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ } }
  function emitAction(type, payload) { socket.emit('play:action', { type, payload: payload || {} }); }
  function countdownEl() {
    let el = $('pCountdown');
    if (!el) { el = document.createElement('div'); el.id = 'pCountdown'; el.className = 'countdown-big hidden'; document.body.appendChild(el); }
    return el;
  }
  function setCountdown(text) {
    const el = countdownEl();
    if (!text) { el.classList.add('hidden'); return; }
    el.textContent = text;
    el.classList.remove('hidden');
  }
  let goTimer = null;
  function flashGo() {
    const el = document.createElement('div');
    el.className = 'go-flash'; el.textContent = 'GO!';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }
  function bindPad(el, action, sfx) {
    if (!el) return;
    let lastDown = 0;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      emitAction(action, {});
      if (sfx) Q.sfx[sfx] ? Q.sfx[sfx]() : 0;
      vibrate(6);
      el.classList.remove('pressed');
      void el.offsetWidth;
      el.classList.add('pressed');
      lastDown = Date.now();
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function colorForLabel(label) {
    const cols = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
    let h = 2166136261; const s = String(label);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return cols[(h >>> 0) % cols.length];
  }

  /* ─────────── neon ring timer helpers (SVG stroke-dashoffset) ─────────── */
  const RING_C = 2 * Math.PI * 52; // circle r=52 in 120x120 viewBox
  function paintRing(wrap, ring, frac, leftMs) {
    const f = U.clamp(frac, 0, 1);
    if (ring) {
      const off = (RING_C * (1 - f)).toFixed(2);
      try { ring.style.strokeDashoffset = off; } catch (e) { /* ignore */ }
      ring.setAttribute('stroke-dashoffset', off);
    }
    if (wrap) {
      const crit = leftMs <= 1000;
      const low = leftMs <= 3000 && !crit;
      wrap.classList.toggle('crit', crit);
      wrap.classList.toggle('low', low);
    }
  }

  /* ─────────── signature → which screen to build ─────────── */
  function computeSig() {
    if (!state) return 'loading';
    if (!state.me) return 'join';
    if (state.phase === 'lobby') return `waiting|${state.settings.teamMode ? 1 : 0}|${state.me.team || 0}`;
    const id = state.settings.game, g = state.game || {};
    let base = `${id}|${state.phase}|${g.status || ''}|${g.round || ''}`;
    // 개인 결과(myResult/meResult)는 state→me 순서로 늦게 도착하므로 시그니처에 포함해 화면을 다시 그린다
    const pv = (x) => (x == null ? '' : String(x.rank != null ? x.rank : (x.nickname || x.name || x.id || 'y')));
    base += `|r:${pv(g.myResult)}|tr:${pv(g.meResult)}`;
    if (id === 'ox') base += `|${local.oxChoice || ''}|${g.meAnswer || ''}|${g.meCorrect}|${g.meAwarded || 0}`;
    if (id === 'chosung') base += `|${(g.meCorrect || local.csState === 'correct') ? 1 : 0}|${g.hintRevealed ? 1 : 0}|${g.meCorrectCount || 0}|${g.meRank != null ? g.meRank : ''}|${g.meScore != null ? g.meScore : ''}|${g.meLastRank || ''}|${g.meLastPoints || 0}`;
    if (id === 'ten') base += `|${local.tenPhase}|${g.meStarted ? 1 : 0}|${g.meStopped ? 1 : 0}`;
    if (id === 'color') base += `|${local.colorChoice || ''}|${g.meChoice || ''}|${g.meAlive ? 1 : 0}`;
    if (id === 'snow') base += `|${g.myAlive === false ? 0 : 1}`;
    return base;
  }

  /* ─────────── render ─────────── */
  function render() {
    if (!state) return;
    me = state.me;
    const sig = computeSig();
    if (sig !== lastSig) {
      lastSig = sig;
      buildScreen(sig);
    }
    updateScreen();
    updatePersistent();
  }

  function buildScreen(sig) {
    refs = {};
    const main = $('playMain');
    main.scrollTop = 0;
    if (sig === 'loading') { main.innerHTML = '<div class="p-loading">연결 중…</div>'; curId = ''; return; }
    if (sig === 'join') { curId = 'join'; buildJoin(); return; }
    if (sig.startsWith('waiting')) { curId = 'waiting'; buildWaiting(); return; }
    curId = state.settings.game;
    const g = state.game || {};
    const finished = state.phase === 'finished' || g.status === 'finished';
    switch (curId) {
      case 'rowing': buildRowing(g, finished); break;
      case 'kart': buildKart(g, finished); break;
      case 'lotto': buildLotto(g); break;
      case 'ox': buildOx(g); break;
      case 'chosung': buildChosung(g); break;
      case 'balloon': buildBalloon(g, finished); break;
      case 'ten': buildTen(g); break;
      case 'color': buildColor(g, finished); break;
      case 'racing': buildRacing(g); break;
      case 'dog': buildDog(g, finished); break;
      case 'snow': buildSnow(g, finished); break;
      case 'bowling': buildBowling(g); break;
      default: main.innerHTML = '<div class="p-loading">게임을 준비 중…</div>';
    }
    if (curId !== 'rowing' && curId !== 'kart') setCountdown(null);
  }

  /* ─────────── JOIN ─────────── */
  function buildJoin() {
    const st = state.settings;
    let teamField = '';
    if (st.teamMode) {
      let opts = '';
      for (let n = 1; n <= st.teamCount; n++) opts += `<option value="${n}">${n}팀</option>`;
      teamField = `<label class="join-field">팀 선택<select id="joinTeam">${opts}</select></label>`;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="card join-card">
        <div class="emblem-hero">${EMBLEM_SVG}</div>
        <div class="title">QR 레크리에이션</div>
        <div class="subtitle">닉네임을 입력하고 입장하세요!<br>무대 전광판에 내 이름이 나옵니다</div>
        <label class="join-field">닉네임 (최대 14자)
          <input id="joinNick" type="text" maxlength="14" placeholder="예: 홍길동" value="${esc(storedNick)}" autocomplete="off" enterkeyhint="go">
        </label>
        ${teamField}
        <div class="join-error" id="joinError"></div>
        <button class="join-btn" id="joinBtn" type="button">참여하기 ${Q.icon('send')}</button>
      </div>
      <div class="muted">${st.teamMode ? `단체전 · ${st.teamCount}팀` : '개인전'} · ${esc(state.currentGame.emoji)} ${esc(state.currentGame.name)}</div>
    </div>`;
    const doJoin = () => {
      const nickEl = $('joinNick');
      const nick = nickEl ? nickEl.value.trim() : '';
      if (!nick) { $('joinError').textContent = '닉네임을 입력하세요.'; return; }
      const teamEl = $('joinTeam');
      const team = teamEl ? parseInt(teamEl.value, 10) : null;
      socket.emit('play:join', { clientId, nickname: nick, team }, (res) => {
        if (res && res.ok) {
          try { localStorage.setItem('qrr-nick', res.nickname); } catch (e) { /* ignore */ }
          $('kickedBanner').classList.add('hidden');
          Q.sfx.correct();
        } else if (res && res.error) {
          if ($('joinError')) $('joinError').textContent = res.error;
        }
      });
    };
    $('joinBtn').onclick = doJoin;
    const nickEl = $('joinNick');
    if (nickEl) {
      nickEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doJoin(); } });
      if (!storedNick) setTimeout(() => { try { nickEl.focus(); } catch (e) { /* ignore */ } }, 250);
    }
  }

  /* ─────────── WAITING ROOM ─────────── */
  function buildWaiting() {
    const cg = state.currentGame;
    const st = state.settings;
    const teamPick = st.teamMode ? `<div style="width:100%"><div class="section-label">내 팀 바꾸기</div><div class="team-pick" id="teamPick">${(() => {
      let h = '';
      for (let n = 1; n <= st.teamCount; n++) h += `<button type="button" data-team="${n}" class="${me.team === n ? 'active' : ''}">${n}팀</button>`;
      return h;
    })()}</div></div>` : '';
    $('playMain').innerHTML = `<div class="screen">
      <div class="wait-box">
        <div class="wait-emoji">${Q.icon('clock')}</div>
        <div class="wait-text">호스트가 게임을 시작할 때까지 대기 중<span class="dots"></span></div>
        <div class="wait-game">
          <div class="wg-emoji">${Q.gameIcon(cg.id)}</div>
          <div><div class="wg-name">다음 게임: ${esc(cg.name)}</div><div class="wg-desc">${esc(cg.desc)}</div></div>
        </div>
        <div class="wait-info">${esc(me.nickname)} 님${me.team ? ` · ${me.team}팀` : ''} · 지금 ${state.joinedCount}명 참여 중</div>
        ${teamPick}
        <div class="card" style="text-align:left">
          <div class="section-label">🏆 실시간 점수 TOP 5</div>
          <div class="top-list" id="waitTop">${topScoresHtml(state.topScores)}</div>
        </div>
      </div>
    </div>`;
    const tp = $('teamPick');
    if (tp) tp.querySelectorAll('button').forEach((b) => {
      b.onclick = () => socket.emit('play:join', { clientId, nickname: me.nickname, team: parseInt(b.dataset.team, 10) });
    });
  }
  function topScoresHtml(list) {
    if (!list || !list.length) return '<div class="muted">아직 점수가 없습니다</div>';
    return list.map((x, i) => `<div class="top-row ${me && x.nickname === me.nickname ? 'me' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span><span class="tr-name">${esc(x.nickname)}${x.team ? ` · ${x.team}팀` : ''}</span><span class="tr-val">${x.score}점</span></div>`).join('');
  }
  function resultsHtml(results, opts) {
    if (!results || !results.length) return '<div class="muted">결과가 없습니다</div>';
    opts = opts || {};
    return results.map((r) => {
      const name = r.nickname || r.name || (r.team ? r.team + '팀' : '?');
      const isMe = me && (r.id === me.id || (opts.teamMode && r.team === me.team));
      let val = '';
      if (opts.value) val = opts.value(r);
      return `<div class="top-row ${isMe ? 'me' : ''}"><span>${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</span><span class="tr-name">${esc(name)}${isMe ? ' (나)' : ''}</span><span class="tr-val">${esc(val)}</span></div>`;
    }).join('');
  }

  /* ─────────── 🚣 ROWING ─────────── */
  function buildRowing(g, finished) {
    if (finished) {
      const res = g.results || [];
      const mine = g.myResult || res.find((r) => r.id === g.myRacerId);
      const top3 = res.slice(0, 3).map((r) => ({ ...r, nickname: r.name }));
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${mine && mine.rank === 1 ? Q.icon('trophy') : Q.icon('racing')}</div>
          <div class="rc-title">${mine ? (mine.finishTime != null ? `${mine.rank}위! ${U.formatTime(mine.finishTime)}` : '미완주…') : '레이스 종료!'}</div>
          <div class="rc-sub">${mine ? `광클 ${mine.taps}회 · ${mine.progress}m` : '무대 전광판에서 전체 순위를 확인하세요'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏁 TOP 3</div><div class="top-list">${resultsHtml(top3, { value: (r) => r.finishTime != null ? U.formatTime(r.finishTime) : '-' })}</div></div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="title">${Q.gameIcon('rowing')} 조정 광클 배틀</div>
      <div class="card progress-wrap">
        <div class="progress-row"><span>내 배${state.settings.teamMode ? ` (${me.team}팀)` : ''}</span><span class="pr-val" id="rwProg">0.0m</span></div>
        <div class="progress-track"><div class="progress-fill" id="rwFill"></div></div>
        <div class="progress-row" style="margin-bottom:0;margin-top:8px"><span class="muted" id="rwRank">출발을 기다리는 중…</span><span class="muted" id="rwTaps">0회</span></div>
      </div>
      <button class="tap-pad rowing" id="rowPad" type="button"><span class="tp-emoji">${Q.icon('rowing')}</span><span class="tp-text">젓기!</span><span class="tp-sub">화면을 계속 두드리세요 (광클!)</span></button>
      <div class="muted">출발 5초 후 무대가 <b>TOP 5 줌인</b>으로 전환됩니다</div>
    </div>`;
    refs.prog = $('rwProg'); refs.fill = $('rwFill'); refs.rank = $('rwRank'); refs.taps = $('rwTaps'); refs.pad = $('rowPad');
    bindPad(refs.pad, 'row', 'tap');
    updateRowing({ status: g.status, countdown: g.countdown, elapsed: g.elapsed, zoom: g.zoom, racers: null });
  }
  function updateRowing(frame) {
    if (curId !== 'rowing' || !refs.prog) return;
    if (frame.status === 'countdown') setCountdown(String(Math.max(1, Math.ceil(frame.countdown || 1))));
    else setCountdown(null);
    refs._cd = frame.status;
  }

  /* ─────────── 🏎️ KART ─────────── */
  function buildKart(g, finished) {
    if (finished) {
      const res = g.results || [];
      const mine = g.myResult || res.find((r) => r.id === g.myRacerId);
      const top3 = res.slice(0, 3).map((r) => ({ ...r, nickname: r.name }));
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${mine && mine.rank === 1 ? Q.icon('trophy') : Q.icon('racing')}</div>
          <div class="rc-title">${mine ? (mine.finishTime != null ? `${mine.rank}위! ${U.formatTime(mine.finishTime)}` : '미완주…') : '레이스 종료!'}</div>
          <div class="rc-sub">${mine ? `부스트 ${mine.taps}회 · ${mine.lapsDone}/${g.laps || 3}랩` : ''}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏁 TOP 3</div><div class="top-list">${resultsHtml(top3, { value: (r) => r.finishTime != null ? U.formatTime(r.finishTime) : '-' })}</div></div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="title">${Q.gameIcon('kart')} ${state.settings.teamMode ? '팀 ' : ''}카트 레이스</div>
      <div class="card progress-wrap">
        <div class="progress-row"><span id="ktLap">LAP 1 / ${g.laps || 3}</span><span class="pr-val" id="ktProg">0%</span></div>
        <div class="progress-track"><div class="progress-fill" id="ktFill" style="background:linear-gradient(90deg,#f97316,#ef4444)"></div></div>
        <div class="progress-row" style="margin-bottom:0;margin-top:8px"><span class="muted" id="ktRank">출발을 기다리는 중…</span><span class="muted" id="ktTaps">0회</span></div>
      </div>
      <button class="tap-pad kart" id="kartPad" type="button"><span class="tp-emoji">${Q.icon('kart')}</span><span class="tp-text">부스트!</span><span class="tp-sub">터치로 액셀을 밟으세요</span></button>
      <div class="muted">3랩(300m) 완주! 팀전은 팀원들의 탭이 합쳐집니다</div>
    </div>`;
    refs.lap = $('ktLap'); refs.prog = $('ktProg'); refs.fill = $('ktFill'); refs.rank = $('ktRank'); refs.taps = $('ktTaps'); refs.pad = $('kartPad');
    bindPad(refs.pad, 'boost', 'tap');
  }
  function updateKart(frame) {
    if (curId !== 'kart' || !refs.prog) return;
    if (frame.status === 'countdown') setCountdown(String(Math.max(1, Math.ceil(frame.countdown || 1))));
    else setCountdown(null);
  }

  /* ─────────── 🎲 LOTTO ─────────── */
  function buildLotto(g) {
    $('playMain').innerHTML = `<div class="screen">
      <div class="big-emoji">${Q.icon('lotto')}</div>
      <div class="title">로또 추첨기</div>
      <div class="subtitle" id="lotStatus"></div>
      <div class="card">
        <div class="section-label">🎉 추첨된 공</div>
        <div class="drawn-list" id="lotDrawn"></div>
      </div>
    </div>`;
    refs.drawn = $('lotDrawn'); refs.status = $('lotStatus'); refs.count = null;
  }
  function updateLotto(g) {
    if (!refs.drawn) return;
    const drawn = g.drawn || [];
    if (refs.status) refs.status.textContent = g.status === 'finished' ? '🎉 추첨이 완료되었습니다!' : '유리 믹서에서 공이 뽑히고 있어요… 무대를 봐주세요!';
    refs.drawn.innerHTML = drawn.length ? drawn.map((d) => `<span class="drawn-ball" style="background:${colorForLabel(d.label)}">${esc(d.label)}</span>`).join('') : '<span class="muted">아직 뽑힌 공이 없습니다</span>';
  }

  /* ─────────── ⭕ OX ─────────── */
  let oxTick = null; // { remainingMs, at, round } — 서버 tick으로 동기화되는 남은 시간

  function serverNowMs() { return Date.now() + serverOffset; }
  function oxDiffClass(d) { return d === '하' ? 'ha' : d === '상' ? 'sang' : 'jung'; }
  function oxRemainingMs(g) {
    if (!g || g.status !== 'open') return 0;
    if (oxTick && oxTick.round === g.round && Date.now() - oxTick.at < 1200) {
      return Math.max(0, oxTick.remainingMs - (Date.now() - oxTick.at));
    }
    if (g.endsAt) return Math.max(0, g.endsAt - serverNowMs());
    return 0;
  }

  function lockOx() {
    if (curId !== 'ox' || !state || !state.game || state.game.status !== 'open') return;
    if (refs.oxLocked) return;
    refs.oxLocked = true;
    if (refs.oxO) refs.oxO.disabled = true;
    if (refs.oxX) refs.oxX.disabled = true;
    if (refs.timer) refs.timer.style.width = '0%';
    paintRing(refs.ringWrap, refs.ring, 0, 0);
    if (refs.timeNum) { refs.timeNum.textContent = '0'; refs.timeNum.classList.add('low'); }
    if (!local.oxChoice && !(state.game && state.game.meAnswer) && refs.note) {
      refs.note.textContent = '⏰ 시간 종료! 잠시 후 정답이 공개됩니다…';
    }
  }

  function updateOxTimer() {
    if (curId !== 'ox' || !state || !state.game || !refs.timer) return;
    const g = state.game;
    if (g.status !== 'open') return;
    const left = oxRemainingMs(g);
    const total = g.timeLimitMs || 10000;
    const frac = U.clamp(left / total, 0, 1);
    refs.timer.style.width = (frac * 100) + '%';
    refs.timer.classList.toggle('low', frac < 0.3);
    paintRing(refs.ringWrap, refs.ring, frac, left);
    if (refs.timeNum) {
      refs.timeNum.textContent = String(Math.ceil(left / 1000));
      refs.timeNum.classList.toggle('low', frac < 0.3);
    }
    if (left <= 0) lockOx();
  }

  function oxBadgesHtml(g) {
    return `<div class="ox-badges">
      <span class="ox-tag cat">${esc(g.categoryName || 'OX 퀴즈')}</span>
      <span class="ox-tag diff d-${oxDiffClass(g.difficulty)}">난이도 ${esc(g.difficulty || '-')}</span>
      <span class="ox-tag pts">+${g.points || 0}점</span>
    </div>`;
  }

  function buildOx(g) {
    const status = g.status;
    if (status === 'finished') {
      const first = me && me.rank === 1;
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${first ? 'good' : 'neutral'}">
          <div class="rc-emoji">${first ? Q.icon('trophy') : Q.icon('racing')}</div>
          <div class="rc-title">OX 퀴즈 종료!</div>
          <div class="rc-sub">${me ? `내 순위 <b>${me.rank}위</b> / ${state.joinedCount}명 · 누적 <b>${me.score}점</b>` : '수고하셨습니다!'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 최종 순위 TOP 5</div><div class="top-list">${topScoresHtml(state.topScores)}</div></div>
        <div class="muted">호스트가 새 게임을 시작하면 다시 참여할 수 있어요</div>
      </div>`;
      return;
    }
    if (status === 'revealed') {
      const mine = g.meAnswer || local.oxChoice || null;
      const ok = g.meCorrect === true;
      const ans = g.answer || '';
      $('playMain').innerHTML = `<div class="screen">
        ${oxBadgesHtml(g)}
        <div class="ox-result-card ${mine ? (ok ? 'good' : 'bad') : 'neutral'}">
          <div class="ox-ans-symbol">${ans === 'O' ? Q.icon('circleCheck') : Q.icon('circleX')}</div>
          <div class="ox-ans-title">정답은 <b>${esc(ans)}</b>!</div>
          <div class="ox-ans-sub">${mine ? (ok ? `🎉 정답! +${g.points || 0}점 획득` : `😅 아쉬워요 · 내 선택: ${esc(mine)}`) : '⏱ 응답하지 않았어요'}</div>
        </div>
        <div class="ox-explain">
          <div class="ox-explain-label">💡 해설</div>
          <div class="ox-explain-text">${esc(g.explain || '해설이 없습니다.')}</div>
        </div>
        <div class="tally-row">
          <div class="tally-box o">O <b>${g.tally ? g.tally.O : 0}명</b></div>
          <div class="tally-box x">X <b>${g.tally ? g.tally.X : 0}명</b></div>
        </div>
        <div class="ox-score-line" id="oxScoreLine">${me ? `내 누적 <b>${me.score}점</b> · 현재 <b>${me.rank}위</b> / ${state.joinedCount}명` : ''}</div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 실시간 순위 TOP 5</div><div class="top-list">${topScoresHtml(state.topScores)}</div></div>
        <div class="muted">호스트가 [⏭ 다음 문제]를 누르면 자동으로 넘어갑니다…</div>
      </div>`;
      return;
    }
    if (status === 'ready') {
      $('playMain').innerHTML = `<div class="screen">
        <div class="big-emoji">${Q.icon('ox')}</div>
        <div class="title">OX 퀴즈</div>
        <div class="subtitle">총 ${g.totalQuestions || 30}문항 준비 완료!<br>호스트가 첫 문제를 시작하면 여기에 문제가 나타납니다.</div>
        <div class="card" style="text-align:left">
          <div class="section-label">📌 규칙</div>
          <div class="ox-rules">
            <div>⏱ 문제당 <b>10초</b> 제한시간</div>
            <div>💯 난이도별 배점 <b>하 1점 · 중 2점 · 상 3점</b></div>
            <div>📈 점수는 <b>누적</b>되어 순위에 반영 · 탈락 없음</div>
            <div>🙋 중간에 입장해도 바로 참여 가능!</div>
          </div>
        </div>
        ${me ? `<div class="muted">내 누적 ${me.score}점 · 현재 ${me.rank}위 / ${state.joinedCount}명</div>` : ''}
      </div>`;
      return;
    }
    // status === 'open' (진행 중)
    const picked = local.oxChoice || g.meAnswer || null;
    const locked = !!picked;
    $('playMain').innerHTML = `<div class="screen">
      ${oxBadgesHtml(g)}
      <div class="ox-meta-line">
        <span class="ox-qno">${g.isCustom ? '직접 출제' : `문제 ${g.questionNo || g.round} / ${g.totalQuestions || 30}`}</span>
        <span class="muted">${me ? `내 누적 ${me.score}점 · ${me.rank}위` : ''}</span>
      </div>
      <div class="ox-question" id="oxQ">${esc(g.question || '곧 문제가 출제됩니다…')}</div>
      <div class="ox-timer-row">
        <div class="ring-timer" id="oxRingWrap">
          <svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"></circle><circle class="ring-prog" id="oxRing" cx="60" cy="60" r="52" stroke-dasharray="326.73" stroke-dashoffset="0"></circle></svg>
          <div class="ox-timer-num" id="oxTimeNum">10</div>
        </div>
        <div class="ox-timer-side">
          <div class="timer-line"><div class="timer-fill" id="oxTimer"></div></div>
          <div class="muted">초 읽기 바 — 남은 시간이 3초 이하가 되면 링이 주황→빨강으로 바뀝니다</div>
        </div>
      </div>
      <div class="ox-buttons">
        <button type="button" class="ox-btn o ${picked === 'O' ? 'picked' : ''} ${picked && picked !== 'O' ? 'dim' : ''}" id="oxO" ${locked ? 'disabled' : ''}>${Q.icon('circleCheck')}<small>O</small></button>
        <button type="button" class="ox-btn x ${picked === 'X' ? 'picked' : ''} ${picked && picked !== 'X' ? 'dim' : ''}" id="oxX" ${locked ? 'disabled' : ''}>${Q.icon('circleX')}<small>X</small></button>
      </div>
      <div class="muted" id="oxNote">${picked ? `✅ ${picked}를 선택했습니다! 정답을 기다리는 중…` : 'O 또는 X를 누르세요! (10초 안에)'}</div>
      <div class="muted ox-live" id="oxLive">응답 ${g.liveTally ? (g.liveTally.O + g.liveTally.X) : (g.answered || 0)}명${g.liveTally ? ` · O ${g.liveTally.O} / X ${g.liveTally.X}` : ''}</div>
    </div>`;
    refs.timer = $('oxTimer'); refs.timeNum = $('oxTimeNum'); refs.note = $('oxNote'); refs.live = $('oxLive');
    refs.ringWrap = $('oxRingWrap'); refs.ring = $('oxRing');
    refs.oxO = $('oxO'); refs.oxX = $('oxX'); refs.oxLocked = false;
    const choose = (c) => {
      if (!state || !state.game || state.game.status !== 'open') return;
      if (local.oxChoice || state.game.meAnswer) return;
      if (oxRemainingMs(state.game) <= 0) { lockOx(); return; }
      local.oxChoice = c;
      emitAction('ox:answer', { choice: c });
      vibrate(10); Q.sfx.tap();
      render();
    };
    if (refs.oxO) refs.oxO.onclick = () => choose('O');
    if (refs.oxX) refs.oxX.onclick = () => choose('X');
    if (oxRemainingMs(g) <= 0) lockOx(); else updateOxTimer();
  }

  /* ─────────── 🔤 CHOSUNG ─────────── */
  let csTick = null; // { remainingMs, at, round } — 서버 tick 으로 동기화되는 남은 시간
  function csDiffClass(d) { return d === '하' ? 'ha' : d === '중' ? 'jung' : d === '상' ? 'sang' : 'custom'; }
  function csFmtSec(ms) { return (Math.max(0, ms || 0) / 1000).toFixed(2) + '초'; }
  function csRemainingMs(g) {
    if (!g) return 0;
    if (g.status === 'paused') return Math.max(0, g.remainingMs || 0);
    if (g.status !== 'open') return 0;
    if (csTick && csTick.round === g.round && Date.now() - csTick.at < 1200) {
      return Math.max(0, csTick.remainingMs - (Date.now() - csTick.at));
    }
    if (g.endsAt) return Math.max(0, g.endsAt - serverNowMs());
    return 0;
  }
  function csBadgesHtml(g) {
    return `<div class="ox-badges">
      <span class="ox-tag cat">${esc(g.genreName || '초성 퀴즈')}</span>
      <span class="ox-tag diff d-${csDiffClass(g.difficultyName)}">난이도 ${esc(g.difficultyName || '-')}</span>
      ${g.isCustom ? '<span class="ox-tag pts">직접 출제</span>' : ''}
    </div>`;
  }
  function csRulesHtml() {
    return `<div class="cs-rules">
      <div>⏱ 문제당 <b>10초</b> — 시간이 지나면 답안 입력·제출이 <b>자동으로 닫힙니다</b></div>
      <div>🏆 정답을 가장 빨리 쓴 순서로 <b>1등 100점 · 순위별 -1점 (최소 10점)</b></div>
      <div>📈 점수는 전체 문제를 풀 때까지 <b>누적 합산</b> · 탈락 없음</div>
      <div>🙋 중간에 입장해도 바로 참여 가능!</div>
    </div>`;
  }
  function csTopHtml(top) {
    if (!top || !top.length) return '<div class="muted">아직 점수가 없습니다</div>';
    return top.map((x) => `<div class="top-row ${me && x.nickname === me.nickname ? 'me' : ''}"><span>${x.rank === 1 ? '🥇' : x.rank === 2 ? '🥈' : x.rank === 3 ? '🥉' : x.rank}</span><span class="tr-name">${esc(x.nickname)} <small style="color:#94a3b8">정답 ${x.correctCount || 0}</small></span><span class="tr-val">${x.score}점</span></div>`).join('');
  }
  function csLastLine(g) {
    if (!g || !g.meLastRank) return '';
    return `직전 문제: <b>${csFmtSec(g.meLastElapsedMs)}</b> · ${g.meLastRank}등 <b>+${g.meLastPoints || 0}점</b>`;
  }
  function csMeCumLine(g) {
    if (!me) return '';
    const sc = me.score != null ? me.score : 0;
    const rk = g && g.meRank != null ? g.meRank : me.rank;
    return `내 누적 <b>${sc}점</b> · <b>${rk}위</b> / ${state.joinedCount}명 · 정답 <b>${(g && g.meCorrectCount) || 0}개</b>`;
  }

  function lockChosung(msg) {
    if (curId !== 'chosung' || refs.csLocked) return;
    refs.csLocked = true;
    if (refs.csInput) { refs.csInput.disabled = true; try { refs.csInput.blur(); } catch (e) { /* ignore */ } }
    if (refs.csBtn) refs.csBtn.disabled = true;
    if (refs.timer) refs.timer.style.width = '0%';
    paintRing(refs.csRingWrap, refs.csRing, 0, 0);
    if (refs.csTimeNum) { refs.csTimeNum.textContent = '0'; refs.csTimeNum.classList.add('low'); }
    if (refs.csMsg) {
      refs.csMsg.textContent = msg || '⏰ 시간 종료 · 제출 마감';
      refs.csMsg.classList.add('cs-locked-msg');
      refs.csMsg.classList.remove('cs-err');
    }
    if (refs.csLockBanner) refs.csLockBanner.classList.remove('hidden');
    if (refs.csForm) refs.csForm.classList.add('locked');
  }

  function updateChosungTimer() {
    if (curId !== 'chosung' || !state || !state.game || !refs.timer) return;
    const g = state.game;
    if (g.status !== 'open' && g.status !== 'paused') return;
    const left = csRemainingMs(g);
    const total = g.timeLimitMs || 10000;
    const frac = U.clamp(left / total, 0, 1);
    refs.timer.style.width = (frac * 100) + '%';
    refs.timer.classList.toggle('low', frac < 0.3);
    paintRing(refs.csRingWrap, refs.csRing, frac, left);
    if (refs.csTimeNum) {
      refs.csTimeNum.textContent = String(Math.ceil(left / 1000));
      refs.csTimeNum.classList.toggle('low', frac < 0.3);
    }
    if (g.status === 'open' && left <= 0) lockChosung('⏰ 시간 종료 · 제출 마감');
  }

  function buildChosung(g) {
    const status = g.status;
    const correct = !!(g.meCorrect || local.csState === 'correct');
    const localCorrect = local.csState === 'correct' && local.csRoundRank != null;
    const roundRank = localCorrect ? local.csRoundRank : (g.meRoundRank != null ? g.meRoundRank : null);
    const roundElapsed = localCorrect ? local.csRoundElapsed : (g.meRoundElapsedMs != null ? g.meRoundElapsedMs : null);
    const roundPoints = localCorrect ? (local.csRoundPoints || 0) : (g.meRoundPoints || 0);

    if (status === 'finished') {
      const res = (g.results || []).slice(0, 5);
      const myRank = g.meRank != null ? g.meRank : (me ? me.rank : null);
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${myRank === 1 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${myRank === 1 ? Q.icon('trophy') : Q.icon('racing')}</div>
          <div class="rc-title">초성 퀴즈 종료!</div>
          <div class="rc-sub">${me ? `내 순위 <b>${myRank}위</b> / ${state.joinedCount}명 · 누적 <b>${me.score}점</b> · 정답 <b>${g.meCorrectCount || 0}개</b>` : '수고하셨습니다!'}</div>
          ${csLastLine(g) ? `<div class="rc-sub">${csLastLine(g)}</div>` : ''}
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 최종 순위 TOP 5</div><div class="top-list">${csTopHtml(res.map((r) => ({ rank: r.rank, nickname: r.nickname, score: r.score, correctCount: r.correctCount })))}</div></div>
        <div class="muted">호스트가 새 게임을 시작하면 다시 참여할 수 있어요</div>
      </div>`;
      return;
    }

    if (status === 'revealed') {
      const ans = g.answer || (g.answers && g.answers[0]) || '';
      const aliases = (g.aliases && g.aliases.length) ? `<div class="cs-alias-line">인정 답안: ${esc(g.aliases.join(', '))}</div>` : '';
      const winners = g.winners || [];
      $('playMain').innerHTML = `<div class="screen">
        ${csBadgesHtml(g)}
        <div class="ox-result-card ${correct ? 'good' : 'neutral'}">
          <div class="ox-ans-symbol">${correct ? Q.icon('check') : Q.icon('reveal')}</div>
          <div class="ox-ans-title">정답은 <b>${esc(ans)}</b>!</div>
          ${aliases}
          <div class="ox-ans-sub">${correct
            ? `🎉 정답! ${roundRank || ''}등 · ${csFmtSec(roundElapsed)} · +${roundPoints}점`
            : '😅 아쉬워요! 다음 문제에서 만회해요'}</div>
          ${(g.hint && g.hintRevealed) ? `<div class="ox-ans-sub" style="font-weight:700;color:#fde68a">💡 힌트: ${esc(g.hint)}</div>` : ''}
        </div>
        <div class="ox-score-line">${csMeCumLine(g)}</div>
        ${csLastLine(g) ? `<div class="ox-score-line" style="font-weight:700;color:#cbd5e1">${csLastLine(g)}</div>` : ''}
        <div class="card" style="text-align:left"><div class="section-label">⚡ 이번 문제 정답자 (${g.totalWinners || winners.length}명)</div><div class="top-list">${winners.length ? winners.slice(0, 8).map((w) => `<div class="top-row ${me && w.nickname === me.nickname ? 'me' : ''}"><span>${w.rank === 1 ? '🥇' : w.rank === 2 ? '🥈' : w.rank === 3 ? '🥉' : w.rank}</span><span class="tr-name">${esc(w.nickname)}</span><span class="tr-val">${csFmtSec(w.elapsedMs)} · +${w.points}점</span></div>`).join('') : '<div class="muted">정답자가 없습니다</div>'}</div></div>
        ${g.top && g.top.length ? `<div class="card" style="text-align:left"><div class="section-label">🏆 실시간 누적 순위 TOP 5</div><div class="top-list">${csTopHtml(g.top)}</div></div>` : ''}
        <div class="muted">호스트가 [⏭ 다음 문제]를 누르면 자동으로 넘어갑니다…</div>
      </div>`;
      return;
    }

    if (status === 'ready') {
      $('playMain').innerHTML = `<div class="screen">
        <div class="big-emoji">${Q.icon('chosung')}</div>
        <div class="title">초성 퀴즈</div>
        <div class="subtitle">5장르(음식·도시·영화·나라·연예인) × 3난이도(하·중·상)<br>총 300문항 중 호스트가 고른 문제가 출제됩니다!</div>
        <div class="card" style="text-align:left">
          <div class="section-label">📌 규칙</div>
          ${csRulesHtml()}
        </div>
        ${me ? `<div class="ox-score-line">${csMeCumLine(g)}</div>` : ''}
        ${csLastLine(g) ? `<div class="ox-score-line" style="font-weight:700;color:#cbd5e1">${csLastLine(g)}</div>` : ''}
      </div>`;
      return;
    }

    // 응답을 이미 맞힌 상태 (정답 공개 전)
    if (correct && status !== 'revealed') {
      const winners = (g.winners || []).slice(0, 5);
      $('playMain').innerHTML = `<div class="screen">
        ${csBadgesHtml(g)}
        <div class="result-card good">
          <div class="rc-emoji">${Q.icon('check')}</div>
          <div class="rc-title">정답! ${roundRank || ''}등</div>
          <div class="rc-sub">${csFmtSec(roundElapsed)} · <b>+${roundPoints}점</b> 획득!</div>
          <div class="rc-sub">${csMeCumLine(g)}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 현재 정답자 (${g.totalWinners || g.totalCorrect || 0}명)</div><div class="top-list">${winners.length ? winners.map((w) => `<div class="top-row"><span>${w.rank === 1 ? '🥇' : w.rank === 2 ? '🥈' : w.rank === 3 ? '🥉' : w.rank}</span><span class="tr-name">${esc(w.nickname)}</span><span class="tr-val">${csFmtSec(w.elapsedMs)} · +${w.points}점</span></div>`).join('') : '<div class="muted">아직 없음</div>'}</div></div>
        <div class="muted">${status === 'closed' ? '⏰ 제출 마감 — 호스트가 정답을 공개하면 결과가 표시됩니다' : (status === 'paused' ? '⏸ 일시정지 중 — 호스트가 재개하면 이어서 진행됩니다' : '정답 공개를 기다려 주세요…')}</div>
      </div>`;
      return;
    }

    // status === 'open' | 'paused' | 'closed' (입력 화면)
    const locked = status !== 'open';
    const left = csRemainingMs(g);
    const tiles = Array.from(String(g.chosung || '').replace(/\s+/g, '')).map((c) => `<div class="cs-tile">${esc(c)}</div>`).join('');
    const hintHtml = g.hint
      ? `<div class="cs-hint-box" id="csHint">💡 힌트: ${esc(g.hint)}</div>`
      : (g.hintAvailable ? `<div class="cs-hint-box pending" id="csHint">💡 힌트는 호스트가 [힌트 공개]를 누르면 표시됩니다</div>` : '');
    const banner = status === 'paused'
      ? `<div class="cs-pause-banner">⏸ 일시정지 중 — 호스트가 [▶ 재개]를 누르면 이어서 진행됩니다</div>`
      : (status === 'closed' ? `<div class="cs-closed-banner">⏰ 시간 종료 · 제출 마감 — 정답 공개를 기다리는 중…</div>` : '');
    const msgDefault = status === 'open' ? '정답을 입력하고 제출하세요! (1등 100점 · 순위별 -1점 · 최소 10점)'
      : (status === 'paused' ? '⏸ 일시정지 중입니다. 재개 후 제출하세요.' : '⏰ 시간 종료 · 제출 마감');
    $('playMain').innerHTML = `<div class="screen">
      ${csBadgesHtml(g)}
      <div class="ox-meta-line">
        <span class="ox-qno">${g.isCustom ? '직접 출제' : `문제 ${g.questionNo || g.round} / ${g.totalQuestions || 0}`}${g.questionsPlayed ? ` · 전체 ${g.questionsPlayed}문제째` : ''}</span>
        <span class="${status === 'open' ? 'muted' : 'cs-closed-tag'}">${status === 'open' ? '10초 자동 마감' : (status === 'paused' ? '⏸ 일시정지' : '⏰ 제출 마감')}</span>
      </div>
      <div class="cs-tiles" id="csTiles">${tiles || '<span class="muted">곧 문제가 출제됩니다…</span>'}</div>
      ${hintHtml}
      ${banner}
      <div class="ox-timer-row">
        <div class="ring-timer ${locked ? 'crit' : ''}" id="csRingWrap">
          <svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"></circle><circle class="ring-prog" id="csRing" cx="60" cy="60" r="52" stroke-dasharray="326.73" stroke-dashoffset="0"></circle></svg>
          <div class="ox-timer-num ${locked ? 'low' : ''}" id="csTimeNum">${Math.ceil(left / 1000)}</div>
        </div>
        <div class="ox-timer-side">
          <div class="timer-line"><div class="timer-fill" id="csTimer"></div></div>
          <div class="muted">빠를수록 높은 점수 — 링이 3초 이하에서 주황→빨강으로 바뀝니다</div>
        </div>
      </div>
      <form class="cs-form ${locked ? 'locked' : ''}" id="csForm" autocomplete="off">
        <input id="csInput" type="text" maxlength="30" placeholder="${status === 'closed' ? '⏰ 제출 마감' : (status === 'paused' ? '⏸ 일시정지 중' : '정답을 입력하세요')}" enterkeyhint="send" ${locked ? 'disabled' : ''}>
        <button type="submit" id="csBtn" ${locked ? 'disabled' : ''}>제출</button>
      </form>
      <div class="muted ${locked ? 'cs-locked-msg' : ''}" id="csMsg">${locked ? msgDefault : '정답을 입력하고 제출하세요! (1등 100점 · 순위별 -1점 · 최소 10점)'}</div>
      <div class="ox-score-line">${csMeCumLine(g)}</div>
      ${csLastLine(g) ? `<div class="ox-score-line" style="font-weight:700;color:#cbd5e1">${csLastLine(g)}</div>` : ''}
      <div class="cs-rule-line">⏱ 10초가 지나면 제출이 자동으로 닫힙니다 · 1등 100점 · 순위별 -1점 (최소 10점) · 누적 합산</div>
    </div>`;
    refs.timer = $('csTimer'); refs.csTimeNum = $('csTimeNum');
    refs.csRingWrap = $('csRingWrap'); refs.csRing = $('csRing');
    refs.csInput = $('csInput'); refs.csBtn = $('csBtn'); refs.csMsg = $('csMsg');
    refs.csForm = $('csForm'); refs.csLockBanner = null; refs.csHint = $('csHint');
    refs.csLocked = locked;
    if (locked) paintRing(refs.csRingWrap, refs.csRing, U.clamp(left / (g.timeLimitMs || 10000), 0, 1), status === 'paused' ? left : 0);
    const form = refs.csForm;
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!state || !state.game || state.game.status !== 'open') return;
        if (refs.csLocked) return;
        if (csRemainingMs(state.game) <= 0) { lockChosung('⏰ 시간 종료 · 제출 마감'); return; }
        const inp = refs.csInput;
        const text = inp ? inp.value.trim() : '';
        if (!text) return;
        emitAction('chosung:submit', { text });
        if (inp) inp.value = '';
        if (refs.csMsg) { refs.csMsg.textContent = '제출 중…'; refs.csMsg.classList.remove('cs-err'); }
        try { if (inp) inp.focus(); } catch (e) { /* ignore */ }
        vibrate(6); Q.sfx.tap();
      });
    }
    if (!locked && left <= 0) lockChosung('⏰ 시간 종료 · 제출 마감');
    else updateChosungTimer();
  }

  /* ─────────── 🎈 BALLOON ─────────── */
  function buildBalloon(g, finished) {
    if (finished) {
      const res = g.results || [];
      const mine = g.myResult || res.find((r) => r.id === me.id);
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${Q.icon('balloon')}</div>
          <div class="rc-title">${mine ? `${mine.rank}위 · ${mine.count}개 터뜨림!` : '게임 종료!'}</div>
          <div class="rc-sub">${mine ? '수고했어요!' : '다음 게임에서 다시 도전!'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 TOP 5</div><div class="top-list">${resultsHtml(res.slice(0, 5), { value: (r) => `${r.count}개` })}</div></div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="title">${Q.gameIcon('balloon')} 풍선 터뜨리기</div>
      <div class="stat-grid">
        <div class="stat-box"><div class="sb-val" id="blMy">0</div><div class="sb-lab">내가 터뜨림</div></div>
        <div class="stat-box"><div class="sb-val" id="blLeft">-</div><div class="sb-lab">남은 풍선</div></div>
        <div class="stat-box"><div class="sb-val" id="blTotal">-</div><div class="sb-lab">전체 풍선</div></div>
      </div>
      <button class="tap-pad balloon" id="blPad" type="button"><span class="tp-emoji">${Q.icon('balloon')}</span><span class="tp-text">터뜨리기!</span><span class="tp-sub">화면을 계속 두드리세요</span></button>
      <div class="muted">터뜨릴 때마다 점수 획득! 무대의 풍선이 펑펑 터집니다</div>
    </div>`;
    refs.my = $('blMy'); refs.left = $('blLeft'); refs.total = $('blTotal'); refs.pad = $('blPad');
    refs.myPops = g.myPops || 0; refs.popped = g.popped || 0; refs.totalN = g.total || 0;
    bindPad(refs.pad, 'balloon:pop', 'pop');
  }
  function updateBalloon(g) {
    if (!refs.my) return;
    if (g && g.status === 'playing') { refs.totalN = g.total; }
    refs.popped = Math.max(refs.popped || 0, g && g.popped || 0);
    refs.myPops = Math.max(refs.myPops || 0, g && g.myPops || 0);
    refs.my.textContent = refs.myPops;
    refs.total.textContent = refs.totalN;
    refs.left.textContent = Math.max(0, refs.totalN - refs.popped);
  }

  /* ─────────── 🙈 TEN ─────────── */
  function buildTen(g) {
    const playing = g.status === 'playing';
    const finished = g.status === 'finished' || state.phase === 'finished';
    if (finished) {
      const mine = g.meResult;
      const top5 = (g.results || []).map((r) => ({ ...r, nickname: r.nickname }));
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${mine && mine.rank === 1 ? Q.icon('trophy') : Q.icon('target')}</div>
          <div class="rc-title">${mine ? `${mine.rank}위 · ${(mine.elapsedMs / 1000).toFixed(3)}초` : '기록이 없습니다'}</div>
          <div class="rc-sub">${mine ? `오차 ${mine.diffMs}ms (목표 ${(g.targetMs / 1000).toFixed(2)}초) · +${mine.points}점` : '다음에는 꼭 도전해 보세요!'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 TOP 5</div><div class="top-list">${resultsHtml(top5, { value: (r) => `${(r.elapsedMs / 1000).toFixed(2)}초` })}</div></div>
      </div>`;
      return;
    }
    const started = local.tenPhase === 'counting' || local.tenPhase === 'stopped' || g.meStarted;
    const stopped = local.tenPhase === 'stopped' || g.meStopped;
    if (!playing) {
      $('playMain').innerHTML = `<div class="screen"><div class="big-emoji">${Q.icon('ten')}</div><div class="title">눈감고 10초</div><div class="subtitle">곧 시작됩니다! 눈을 감을 준비하세요</div></div>`;
      return;
    }
    if (!started) {
      $('playMain').innerHTML = `<div class="screen">
        <div class="title">${Q.gameIcon('ten')} 눈감고 10초</div>
        <div class="subtitle">[시작]을 누른 뒤 <b>눈을 감고</b> 마음속으로 10초를 세세요.<br>정확하다 싶을 때 [멈춤!]을 누르면 끝!</div>
        <div class="ten-screen">
          <div class="ten-blind">${Q.icon('ten')}</div>
          <button class="ten-start-btn" id="tenGo" type="button">시작 (눈 감기)</button>
        </div>
      </div>`;
      $('tenGo').onclick = () => { local.tenPhase = 'counting'; emitAction('ten:go', {}); vibrate(20); Q.sfx.tick(); render(); };
      return;
    }
    if (!stopped) {
      $('playMain').innerHTML = `<div class="screen">
        <div class="ten-screen">
          <div class="ten-blind">${Q.icon('ten')}</div>
          <div class="ten-counting-text">눈을 감고 세는 중…</div>
          <div class="muted">정확히 10초라고 생각될 때 누르세요!</div>
          <button class="ten-stop-btn" id="tenStop" type="button">멈춤!</button>
        </div>
      </div>`;
      $('tenStop').onclick = () => { local.tenPhase = 'stopped'; emitAction('ten:stop', {}); vibrate([30, 40, 30]); Q.sfx.pop(); render(); };
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="ten-screen">
        <div class="ten-blind">${Q.icon('check')}</div>
        <div class="ten-counting-text">멈췄습니다!</div>
        <div class="muted">결과를 기다리는 중… (시간은 발표 때 공개!)</div>
        <div class="ten-done-box" id="tenCounts"></div>
      </div>
    </div>`;
    refs.tenCounts = $('tenCounts');
    updateTenCounts();
  }
  let tenCounts = { counting: 0, stopped: 0, total: 0 };
  function updateTenCounts() {
    if (refs.tenCounts) refs.tenCounts.textContent = `시작 ${tenCounts.counting}명 · 멈춤 ${tenCounts.stopped}명 / 전체 ${tenCounts.total}명`;
  }

  /* ─────────── 🌈 COLOR ─────────── */
  function buildColor(g, finished) {
    const st = state.settings;
    if (finished) {
      const res = g.results || [];
      let mine = g.myResult || null;
      if (!mine) {
        if (st.teamMode) mine = res.find((r) => r.team === me.team);
        else mine = res.find((r) => r.id === me.id);
      }
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && (mine.survived || (st.teamMode && mine.rank === 1)) ? 'good' : 'neutral'}">
          <div class="rc-emoji">${Q.icon('color')}</div>
          <div class="rc-title">${mine ? `최종 ${mine.rank}위 · ${mine.score}점` : '게임 종료!'}</div>
          <div class="rc-sub">${mine && !st.teamMode ? (mine.survived ? '🏆 끝까지 살아남았습니다!' : `${mine.outRound}라운드에 탈락…`) : (mine ? `${mine.nickname} 팀` : '')}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 결과</div><div class="top-list">${resultsHtml(res.slice(0, 8), { teamMode: st.teamMode, value: (r) => `${r.score}점` })}</div></div>
      </div>`;
      return;
    }
    if (g.status === 'round' && g.target) {
      const alive = st.teamMode ? true : (g.meAlive || local.colorChoice != null);
      const picked = local.colorChoice || g.meChoice;
      const colors = (g.activeColors || []).map((id) => Q.colorById(id)).filter(Boolean);
      $('playMain').innerHTML = `<div class="screen">
        <div class="title">${Q.gameIcon('color')} 라운드 ${g.round}</div>
        <div class="subtitle">무대 전광판의 <b>글자 뜻(=색깔)</b>을 빨리 누르세요!<br>글자에 칠해진 색이 아닙니다!</div>
        <div class="timer-line"><div class="timer-fill" id="clTimer"></div></div>
        ${!alive ? '<div class="result-card neutral"><div class="rc-emoji">💀</div><div class="rc-title">탈락!</div><div class="rc-sub">다음 라운드를 관전하세요</div></div>' : `
          <div class="color-grid" id="clGrid">${colors.map((c) => `<button type="button" class="color-btn ${picked === c.id ? 'picked' : ''} ${picked && picked !== c.id ? 'dim' : ''}" data-color="${c.id}" style="background:${c.hex}" ${picked ? 'disabled' : ''}>${esc(c.name)}</button>`).join('')}</div>
          <div class="muted" id="clNote">${picked ? '✅ 선택 완료! 결과를 기다리는 중…' : '색깔 버튼을 누르세요!'}</div>`}
      </div>`;
      refs.timer = $('clTimer');
      const grid = $('clGrid');
      if (grid) grid.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          if (local.colorChoice) return;
          local.colorChoice = b.dataset.color;
          emitAction('color:pick', { color: local.colorChoice });
          vibrate(8); Q.sfx.tap(); render();
        };
      });
      return;
    }
    if (g.status === 'intermission' && g.roundResults) {
      const rr = g.roundResults;
      const target = Q.colorById(rr.target) || { name: rr.target };
      const picked = local.colorChoice || g.meChoice;
      const ok = picked === rr.target;
      const wasAlive = st.teamMode ? true : !!g.meAlive;
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${ok ? 'good' : 'bad'}">
          <div class="rc-emoji">${ok ? '🎉' : picked ? '😅' : '⏰'}</div>
          <div class="rc-title">${ok ? '정답!' : picked ? '오답!' : '시간 초과!'}</div>
          <div class="rc-sub">정답 색깔은 <b>${esc(target.name)}</b>${picked ? ` · 내 선택: ${esc((Q.colorById(picked) || { name: picked }).name)}` : ''}</div>
        </div>
        ${wasAlive ? '' : '<div class="muted">이번 라운드에서 탈락했습니다… 다음 라운드를 관전하세요</div>'}
        <div class="muted" id="clWait">${g.round >= g.maxRounds ? '마지막 라운드! 결과 집계 중…' : '다음 라운드 준비 중…'}</div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen"><div class="big-emoji">${Q.icon('color')}</div><div class="title">색깔 눈치 게임</div><div class="subtitle">곧 첫 라운드가 시작됩니다!</div></div>`;
  }

  /* ─────────── 🏇 RACING ─────────── */
  function buildRacing(g) {
    $('playMain').innerHTML = `<div class="screen">
      <div class="big-emoji">${Q.icon('racing')}</div>
      <div class="title">경품 달리기 추첨</div>
      <div class="subtitle" id="rcStatus"></div>
      <div class="card" style="text-align:left"><div class="section-label">🏁 이번 회차 레인</div><div class="lane-list" id="rcLanes"></div></div>
      <div class="card" id="rcResultCard" style="display:none"></div>
    </div>`;
    refs.status = $('rcStatus'); refs.lanes = $('rcLanes'); refs.resCard = $('rcResultCard');
  }
  function updateRacing(g) {
    if (!refs.lanes) return;
    const running = g.status === 'running';
    const finished = g.status === 'finished';
    refs.status.textContent = finished ? '🎉 추첨 완료! 무대에서 당첨자를 확인하세요' : running ? '달리는 중… 과연 누가 결승선을 먼저 끊을까요?' : '곧 달리기가 시작됩니다!';
    const winnerIds = new Set((g.winners && (finished || running)) ? [] : (g.winners || []).map((w) => w.id));
    refs.lanes.innerHTML = (g.lanes || []).map((l, i) => `<div class="lane-row ${finished && l.isWinner ? 'winner' : ''}"><span class="lr-num">${i + 1}</span><span class="lr-name">${finished && l.isWinner ? '🎁 ' : ''}${esc(l.label)}</span>${finished && l.isWinner ? '<span>당첨!</span>' : ''}</div>`).join('') || '<div class="muted">출전 명단 준비 중…</div>';
    const winners = g.winners || [];
    if (finished && winners.length) {
      const mineWin = winners.some((w) => w.label === me.nickname);
      refs.resCard.style.display = 'block';
      refs.resCard.innerHTML = mineWin
        ? `<div class="result-card good" style="padding:14px"><div class="rc-emoji">🎉</div><div class="rc-title">축하합니다! 당첨!</div><div class="rc-sub">${esc(me.nickname)} 님이 경품 당첨자입니다!</div></div>`
        : `<div class="result-card neutral" style="padding:14px"><div class="rc-emoji">🎁</div><div class="rc-title">당첨자: ${esc(winners.map((w) => w.label).join(', '))}</div><div class="rc-sub">아쉽게도 이번엔… 다음 회차를 노려보세요!</div></div>`;
    } else {
      refs.resCard.style.display = 'none';
    }
  }

  /* ─────────── 🐶 DOG ─────────── */
  function buildDog(g, finished) {
    if (finished) {
      const w = g.winner;
      const mine = w && me && w.id === me.id;
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine ? 'good' : 'neutral'}">
          <div class="rc-emoji">${mine ? Q.icon('trophy') : Q.icon('dog')}</div>
          <div class="rc-title">${mine ? '강아지가 나를 불렀어요!' : (w ? `강아지가 ${esc(w.nickname)}에게 갔어요` : '아무도 부르지 않았어요…')}</div>
          <div class="rc-sub">${w ? `${esc(w.nickname)} · ${w.calls}회 부름${mine ? ' (+100점)' : ''}` : '다음 판에서는 꼭 불러보세요!'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">📣 많이 부른 사람</div><div class="top-list">${(g.top || []).map((c, i) => `<div class="top-row ${me && c.id === me.id ? 'me' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span><span class="tr-name">${esc(c.nickname)}</span><span class="tr-val">${c.calls}회</span></div>`).join('') || '<div class="muted">기록 없음</div>'}</div></div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="title">${Q.gameIcon('dog')} 강아지 부르기</div>
      <div class="timer-line"><div class="timer-fill" id="dgTimer"></div></div>
      <div class="stat-grid">
        <div class="stat-box"><div class="sb-val" id="dgMy">0</div><div class="sb-lab">내가 부른 횟수</div></div>
        <div class="stat-box"><div class="sb-val" id="dgTotal">0</div><div class="sb-lab">전체 부르기</div></div>
        <div class="stat-box"><div class="sb-val" id="dgRank">-</div><div class="sb-lab">내 순위</div></div>
      </div>
      <button class="tap-pad dog" id="dgPad" type="button"><span class="tp-emoji">${Q.icon('dog')}</span><span class="tp-text">이리와! 부르기</span><span class="tp-sub">연타할수록 강아지가 내게 옵니다!</span></button>
      <div class="card" style="text-align:left"><div class="section-label">📣 많이 부른 사람</div><div class="top-list" id="dgTop"><div class="muted">아직 없음</div></div></div>
    </div>`;
    refs.timer = $('dgTimer'); refs.my = $('dgMy'); refs.total = $('dgTotal'); refs.rank = $('dgRank'); refs.top = $('dgTop'); refs.pad = $('dgPad');
    local.dogCalls = (g.meCalls || 0);
    refs.my.textContent = local.dogCalls;
    bindPad(refs.pad, 'dog:call', 'tap');
    if (g.meCalls) { /* keep */ }
  }
  function updateDog(g) {
    if (!refs.my) return;
    if (g && g.status === 'calling') {
      refs.my.textContent = Math.max(local.dogCalls, g.meCalls || 0);
    }
  }
  function updateDogTick(f) {
    if (curId !== 'dog' || !refs.my) return;
    refs.total.textContent = f.total || 0;
    const top = f.top || [];
    const myPos = top.findIndex((c) => me && c.id === me.id);
    refs.rank.textContent = myPos >= 0 ? (myPos + 1) + '위' : '-';
    if (refs.top) refs.top.innerHTML = top.length ? top.map((c, i) => `<div class="top-row ${me && c.id === me.id ? 'me' : ''}"><span>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span><span class="tr-name">${esc(c.nickname)}</span><span class="tr-val">${c.calls}회</span></div>`).join('') : '<div class="muted">아직 없음</div>';
    if (refs.timer && f.endsAt) refs.timer.style.width = (U.clamp((f.endsAt - Date.now()) / (state.game.windowMs || 6000), 0, 1) * 100) + '%';
  }

  /* ─────────── ❄️ SNOW ─────────── */
  function buildSnow(g, finished) {
    if (finished) {
      const res = g.results || [];
      const mine = g.myResult || res.find((r) => r.id === g.myId);
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${mine && mine.rank === 1 ? Q.icon('trophy') : Q.icon('snow')}</div>
          <div class="rc-title">${mine ? `${mine.rank}위 · ${mine.alive ? '생존!' : 'OUT'}` : '눈싸움 종료!'}</div>
          <div class="rc-sub">${mine ? `남은 HP ${mine.hp} · ${mine.thrown}회 투척 · ${mine.hitDealt} 피해` : ''}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 TOP 8</div><div class="top-list">${resultsHtml(res.slice(0, 8), { value: (r) => r.alive ? `생존 HP ${r.hp}` : 'OUT' })}</div></div>
      </div>`;
      return;
    }
    const alive = g.myAlive !== false;
    $('playMain').innerHTML = `<div class="screen">
      <div class="title">${Q.gameIcon('snow')} 눈싸움</div>
      <div class="stat-grid">
        <div class="stat-box"><div class="sb-val" id="snHp">${g.myHp != null ? g.myHp : 100}</div><div class="sb-lab">내 눈사람 HP</div></div>
        <div class="stat-box"><div class="sb-val" id="snAlive">${g.aliveCount != null ? g.aliveCount : '-'}</div><div class="sb-lab">남은 눈사람</div></div>
        <div class="stat-box"><div class="sb-val" id="snThrow">0</div><div class="sb-lab">내 투척</div></div>
      </div>
      <div class="progress-track"><div class="progress-fill" id="snFill" style="width:${g.myHp != null ? g.myHp : 100}%;background:linear-gradient(90deg,#38bdf8,#818cf8)"></div></div>
      ${alive ? `<button class="tap-pad snow" id="snPad" type="button"><span class="tp-emoji">${Q.icon('snow')}</span><span class="tp-text">눈뭉치 던지기!</span><span class="tp-sub">터치할 때마다 상대에게 눈뭉치 발사!</span></button>`
        : `<div class="result-card bad"><div class="rc-emoji">💀</div><div class="rc-title">OUT!</div><div class="rc-sub">눈사람이 무너졌습니다… 남은 친구들을 응원해 주세요</div></div>`}
      <div class="muted">마지막까지 살아남는 눈사람이 승리!</div>
    </div>`;
    refs.hp = $('snHp'); refs.alive = $('snAlive'); refs.thrown = $('snThrow'); refs.fill = $('snFill'); refs.pad = $('snPad');
    local.snowThrows = 0;
    if (refs.pad) {
      bindPad(refs.pad, 'snow:throw', 'pop');
      refs.pad.addEventListener('pointerdown', () => { local.snowThrows++; if (refs.thrown) refs.thrown.textContent = local.snowThrows; });
    }
  }
  function updateSnowTick(f) {
    if (curId !== 'snow' || !refs.hp || !state || !state.game) return;
    if (f.aliveCount != null) refs.alive.textContent = f.aliveCount;
    if (f.hp != null) {
      refs.hp.textContent = f.hp;
      refs.fill.style.width = U.clamp(f.hp, 0, 100) + '%';
    }
  }

  /** 개인 경량 tick(me:tick) — 내 진행/체력/점수만 반영 (전체 배열 없음) */
  function onMeTick(f) {
    if (!f || !state || !state.game) return;
    const g = state.game;
    const t = f.t;
    if (t === 'rowing') {
      if (curId !== 'rowing' || !refs.prog) return;
      g.zoom = !!f.zoom;
      refs.prog.textContent = (f.p || 0).toFixed(1) + 'm';
      refs.fill.style.width = U.clamp(f.p || 0, 0, 100) + '%';
      refs.taps.textContent = (f.taps || 0) + '회';
      const total = f.total || g.total || 0;
      refs.rank.textContent = f.ft != null ? `🏁 완주 ${f.rank}위 · ${U.formatTime(f.ft)}` : `${f.rank || '-'}위 / ${total}척 · ${g.zoom ? '📹 TOP 5 줌인' : '전체 시점'}`;
    } else if (t === 'kart') {
      if (curId !== 'kart' || !refs.prog) return;
      const laps = f.laps || g.laps || 3, totalDist = laps * 100;
      const pct = U.clamp((f.dist || 0) / totalDist * 100, 0, 100);
      refs.prog.textContent = Math.round(pct) + '%';
      refs.fill.style.width = pct + '%';
      if (refs.lap) refs.lap.textContent = `LAP ${Math.min(laps, Math.floor((f.dist || 0) / 100) + 1)} / ${laps}`;
      if (refs.taps) refs.taps.textContent = (f.taps || 0) + '회';
      refs.rank.textContent = f.ft != null ? `🏁 완주 ${f.rank}위 · ${U.formatTime(f.ft)}` : `${f.rank || '-'}위 / ${f.total || g.total || 0}대`;
    } else if (t === 'snow') {
      g.myHp = f.hp; g.myAlive = f.alive; g.aliveCount = f.aliveCount;
      if (curId === 'snow') {
        if (computeSig() !== lastSig) { render(); return; }
        updateSnowTick(f);
      }
    } else if (t === 'dog') {
      if (curId !== 'dog' || !refs.my) return;
      local.dogCalls = Math.max(local.dogCalls || 0, f.myCalls || 0);
      refs.my.textContent = local.dogCalls;
      if (f.total != null && refs.total) refs.total.textContent = f.total;
      if (f.score != null && state.me) { state.me.score = f.score; updatePersistent(); }
    } else if (t === 'balloon') {
      if (curId !== 'balloon' || !refs.my) return;
      if (f.myPops != null) { refs.myPops = Math.max(refs.myPops || 0, f.myPops); refs.my.textContent = refs.myPops; }
      if (f.total != null) { refs.totalN = f.total; refs.total.textContent = refs.totalN; }
      if (f.popped != null) { refs.popped = f.popped; refs.left.textContent = Math.max(0, (refs.totalN || 0) - refs.popped); }
      if (f.score != null && state.me) { state.me.score = f.score; updatePersistent(); }
    }
  }

  /* ─────────── 🎳 BOWLING ─────────── */
  function buildBowling(g) {
    const finished = g.status === 'finished' || state.phase === 'finished';
    if (finished) {
      const res = g.results || [];
      const mine = g.myResult;
      $('playMain').innerHTML = `<div class="screen">
        <div class="result-card ${mine && mine.rank <= 3 ? 'good' : 'neutral'}">
          <div class="rc-emoji">${Q.icon('bowling')}</div>
          <div class="rc-title">${mine ? `${mine.rank}위 · ${mine.score}핀${mine.strike ? ' 🔥STRIKE!' : mine.spare ? ' ✨SPARE' : ''}` : '게임 종료!'}</div>
          <div class="rc-sub">${mine ? `투구: ${mine.rolls.join(' + ')}` : '참가자만 투구했어요'}</div>
        </div>
        <div class="card" style="text-align:left"><div class="section-label">🏆 TOP 8</div><div class="top-list">${resultsHtml(res.slice(0, 8), { value: (r) => `${r.score}핀` })}</div></div>
      </div>`;
      return;
    }
    $('playMain').innerHTML = `<div class="screen">
      <div class="big-emoji">${Q.icon('bowling')}</div>
      <div class="title">볼링</div>
      <div class="subtitle">무대 전광판에서 투구를 지켜보세요!<br>내 차례가 되면 결과가 여기에 표시됩니다</div>
      <div class="card" id="bwCard" style="width:100%"><div class="muted">차례를 기다리는 중…</div></div>
    </div>`;
    refs.card = $('bwCard');
  }
  function updateBowlingRoll(d) {
    if (curId !== 'bowling' || !refs.card || !state) return;
    const myId = state.settings.teamMode ? 'team-' + me.team : me.id;
    if (d.playerId !== myId) return;
    const res = d.strike ? '🔥 STRIKE!' : d.spare ? '✨ SPARE!' : (d.pins === 0 ? '😅 거터…' : `${d.pins}핀!`);
    refs.card.innerHTML = `<div class="result-card ${d.pins >= 8 ? 'good' : 'neutral'}" style="padding:14px"><div class="rc-emoji">🎳</div><div class="rc-title">${res}</div><div class="rc-sub">${d.roll}구 · 합계 ${d.frameTotal}핀</div></div>`;
    if (d.strike || d.spare) Q.sfx.win(); else Q.sfx.pop();
  }

  /* ─────────── dynamic updates (state-driven) ─────────── */
  function updateScreen() {
    const g = state.game; if (!g) return;
    if (curId === 'waiting' && $('waitTop')) $('waitTop').innerHTML = topScoresHtml(state.topScores);
    if (curId === 'chosung') updateChosungTimer();
    if (curId === 'lotto') updateLotto(g);
    if (curId === 'balloon') updateBalloon(g);
    if (curId === 'racing') updateRacing(g);
    if (curId === 'dog') updateDog(g);
    if (curId === 'ox') updateOxTimer();
  }

  function updatePersistent() {
    // header me chip
    const meEl = $('pMe');
    if (me) {
      meEl.innerHTML = `<span class="me-chip"><span class="dot" style="background:${esc(me.color)}"></span>${esc(me.nickname)}${me.team ? ' · ' + me.team + '팀' : ''}</span>`;
    } else meEl.innerHTML = '';
    // scoreline
    const sl = $('pScoreline');
    if (me) {
      let teamTxt = '';
      if (state.settings.teamMode && state.teamScores && state.teamScores.length) {
        const mineT = state.teamScores.find((t) => t.team === me.team);
        if (mineT) teamTxt = ` · 🚩 ${mineT.name} ${mineT.score}점`;
      }
      sl.innerHTML = `🏆 내 점수 <b>${me.score}점</b> · ${me.rank}위 / ${state.joinedCount}명${teamTxt}${connected ? '' : ' · ⚠ 연결 재시도 중'}`;
    } else {
      sl.innerHTML = connected ? '' : '⚠ 서버 연결 재시도 중…';
    }
    // danmaku bar disabled state
    const bar = $('danmakuBar');
    const enabled = state.danmakuEnabled && !!me;
    $('dmInput').disabled = !enabled;
    $('dmSend').disabled = !enabled;
    document.querySelectorAll('.dm-quick').forEach((b) => { b.disabled = !enabled; });
    $('dmInput').placeholder = !me ? '입장 후 응원 메시지를 보낼 수 있어요' : (state.danmakuEnabled ? '응원 한마디!' : '응원 기능이 꺼져 있습니다');
    // pause overlay
    const ov = $('pOverlay');
    if (state.phase === 'paused') {
      if (!ov.querySelector('.pause-overlay')) ov.innerHTML = `<div class="pause-overlay"><div class="po-emoji">⏸</div><div class="po-text">일시정지됨</div><div class="po-sub">호스트가 다시 시작할 때까지 잠시만 기다려 주세요</div></div>`;
    } else {
      if (ov.firstChild) ov.innerHTML = '';
    }
  }

  /* ─────────── tick (공통 경량 요약) ─────────── */
  function onTick(frame) {
    if (!frame || !state) return;
    const g = state.game;
    if (frame.t === 'rowing') {
      if (g && g.id === 'rowing') {
        if (frame.status) g.status = frame.status;
        if (frame.countdown != null) g.countdown = frame.countdown;
        if (frame.elapsed != null) g.elapsed = frame.elapsed;
        if (frame.zoom != null) g.zoom = frame.zoom;
        if (frame.total != null) g.total = frame.total;
      }
      updateRowing(frame);
    } else if (frame.t === 'kart') {
      if (g && g.id === 'kart') {
        if (frame.status) g.status = frame.status;
        if (frame.countdown != null) g.countdown = frame.countdown;
        if (frame.elapsed != null) g.elapsed = frame.elapsed;
        if (frame.laps != null) g.laps = frame.laps;
        if (frame.total != null) g.total = frame.total;
      }
      updateKart(frame);
    } else if (frame.t === 'dog') {
      updateDogTick(frame);
    } else if (frame.t === 'snow') {
      if (g && g.id === 'snow') {
        if (frame.aliveCount != null) g.aliveCount = frame.aliveCount;
        if (frame.elapsed != null) g.elapsed = frame.elapsed;
      }
      if (curId === 'snow' && refs.alive) refs.alive.textContent = frame.aliveCount != null ? frame.aliveCount : '-';
    } else if (frame.t === 'balloon') {
      if (curId === 'balloon' && refs.my) {
        if (frame.total != null) refs.totalN = frame.total;
        if (frame.popped != null) refs.popped = frame.popped;
        refs.total.textContent = refs.totalN || 0;
        refs.left.textContent = Math.max(0, (refs.totalN || 0) - (refs.popped || 0));
      }
    } else if (frame.t === 'ten') {
      tenCounts.counting = frame.counting || 0; tenCounts.stopped = frame.stopped || 0;
      if (!tenCounts.total) tenCounts.total = (state.game && state.game.totalPlayers) || 0;
      updateTenCounts();
    } else if (frame.t === 'ox' && curId === 'ox' && state.game && state.game.status === 'open') {
      if (frame.status === 'open' && frame.remainingMs != null) oxTick = { remainingMs: frame.remainingMs, at: Date.now(), round: frame.round };
      if (frame.status === 'open' && frame.O != null) {
        if (refs.live) refs.live.textContent = `응답 ${frame.answered || 0}명 · O ${frame.O || 0} / X ${frame.X || 0}`;
      }
      updateOxTimer();
    } else if (frame.t === 'chosung' && curId === 'chosung' && state.game && state.game.status === 'open') {
      if (frame.status === 'open' && frame.remainingMs != null) csTick = { remainingMs: frame.remainingMs, at: Date.now(), round: frame.round };
      updateChosungTimer();
    } else if (frame.t === 'color' && curId === 'color' && state.game && state.game.status === 'round' && !local.colorChoice) {
      const n = document.getElementById('clNote'); if (n) n.textContent = `응답 ${frame.answered || 0}명 · 색깔 버튼을 누르세요!`;
    }
  }

  /* ─────────── events ─────────── */
  function onEvent(name, data) {
    if (!data && name !== 'paused') data = {};
    switch (name) {
      case 'ox:ask': local.oxChoice = null; oxTick = null; Q.sfx.tick(); break;
      case 'ox:reveal': if (data.correctCount > 0) Q.sfx.correct(); else Q.sfx.wrong(); break;
      case 'ox:finish': Q.sfx.win(); break;
      case 'chosung:ask':
        local.csState = ''; local.csMsg = ''; local.csRank = null;
        local.csRoundRank = null; local.csRoundElapsed = null; local.csRoundPoints = 0;
        csTick = null; Q.sfx.tick(); break;
      case 'chosung:hint':
        if (refs.csHint) { refs.csHint.textContent = '💡 힌트: ' + (data.hint || ''); refs.csHint.classList.remove('pending'); }
        Q.sfx.tick(); break;
      case 'chosung:correct':
        if (me && data.id === me.id) {
          local.csState = 'correct'; local.csRank = data.rank;
          local.csRoundRank = data.rank; local.csRoundElapsed = data.elapsedMs; local.csRoundPoints = data.points;
          Q.sfx.correct(); vibrate([30, 40, 30]);
        }
        break;
      case 'chosung:wrong':
        if (me && data.id === me.id) {
          local.csState = 'wrong'; local.csMsg = '❌ 틀렸어요! 다시 시도해 보세요!';
          if (refs.csMsg) { refs.csMsg.textContent = local.csMsg; refs.csMsg.classList.add('cs-err'); refs.csMsg.classList.remove('cs-locked-msg'); }
          if (refs.csInput && !refs.csLocked) { try { refs.csInput.focus(); } catch (e) { /* ignore */ } }
          Q.sfx.wrong(); vibrate(40);
          return; // 입력 포커스를 유지하기 위해 전체 리렌더 생략
        }
        break;
      case 'chosung:closed':
        lockChosung('⏰ 시간 종료 · 제출 마감');
        return;
      case 'chosung:paused':
        if (refs.csMsg) { refs.csMsg.textContent = '⏸ 일시정지 중입니다. 재개 후 제출하세요.'; }
        return;
      case 'chosung:close':
        break;
      case 'chosung:finish':
        Q.sfx.win(); break;
      case 'balloon:pop':
        if (refs.pad) { refs.pad.classList.remove('popped'); void refs.pad.offsetWidth; refs.pad.classList.add('popped'); }
        if (me && data.popper === me.id) { refs.myPops = data.myPops; Q.sfx.pop(); }
        refs.popped = data.popped; if (data.total) refs.totalN = data.total;
        if (refs.my) { refs.my.textContent = refs.myPops || 0; refs.total.textContent = refs.totalN || 0; refs.left.textContent = Math.max(0, (refs.totalN || 0) - (refs.popped || 0)); }
        return; // no rebuild needed
      case 'balloon:finish': Q.sfx.win(); break;
      case 'color:round': local.colorChoice = null; Q.sfx.tick(); break;
      case 'color:roundEnd':
        if (data.target && local.colorChoice === data.target) { Q.sfx.correct(); vibrate(15); } else { Q.sfx.wrong(); }
        break;
      case 'color:finish': Q.sfx.win(); break;
      case 'dog:start': local.dogCalls = 0; Q.sfx.whoosh(); break;
      case 'dog:winner': Q.sfx.win(); break;
      case 'ten:start': local.tenPhase = ''; Q.sfx.whoosh(); break;
      case 'ten:result': Q.sfx.win(); break;
      case 'race:start': Q.sfx.whoosh(); break;
      case 'race:finish': Q.sfx.win(); break;
      case 'lotto:ball': Q.sfx.popper ? Q.sfx.popper() : Q.sfx.pop(); break;
      case 'lotto:done': Q.sfx.win(); break;
      case 'rowing:go': case 'kart:go': flashGo(); if (curId === 'rowing' || curId === 'kart') setCountdown(null); break;
      case 'rowing:finish': case 'kart:finish': case 'snow:finish': case 'bowling:finish': Q.sfx.win(); break;
      case 'bowling:start': local.lastRoll = null; Q.sfx.whoosh(); break;
      case 'bowling:roll': updateBowlingRoll(data); return;
      case 'snow:hit': {
        // my own throw count is local; update hp display via tick
        break;
      }
    }
    render();
  }

  /* ─────────── danmaku ─────────── */
  function sendDanmaku(text) {
    if (!me) { toast('먼저 입장해 주세요!'); return; }
    if (!state || !state.danmakuEnabled) { toast('응원 기능이 꺼져 있습니다'); return; }
    const t = String(text || '').trim().slice(0, 40);
    if (!t) return;
    const now = Date.now();
    if (now - dmLastSent < 700) { toast('잠깐! 너무 빨라요 😆'); return; }
    dmLastSent = now;
    socket.emit('play:danmaku', { text: t });
  }
  function showDanmaku(item) {
    if (!item) return;
    const w = $('pDanmakuOverlay');
    const el = document.createElement('div');
    el.className = 'pd-item';
    el.innerHTML = `<span style="color:${esc(item.color || '#fff')}">${esc(item.nickname)}</span> ${esc(item.text)}`;
    w.appendChild(el);
    setTimeout(() => el.remove(), 3500);
    while (w.children.length > 4) w.firstElementChild.remove();
  }

  /* ─────────── rAF loop: timer bars & countdown ─────────── */
  function loop() {
    requestAnimationFrame(loop);
    if (!state || !state.game) return;
    const g = state.game;
    if (curId === 'ox') updateOxTimer();
    if (curId === 'chosung') updateChosungTimer();
    if (refs.timer && curId !== 'ox' && curId !== 'chosung') {
      let frac = -1;
      if (curId === 'color' && g.status === 'round' && g.deadline) frac = (g.deadline - Date.now()) / g.winMs;
      else if (curId === 'dog' && g.status === 'calling' && g.endsAt) frac = (g.endsAt - Date.now()) / (g.windowMs || 6000);
      if (frac >= 0) {
        const f = U.clamp(frac, 0, 1);
        refs.timer.style.width = (f * 100) + '%';
        refs.timer.classList.toggle('low', f < 0.3);
      }
    }
    if (curId === 'dog' && refs.timer && g.status === 'calling' && g.endsAt && state.phase === 'playing') {
      // while ticking, endsAt comes from state snapshot initially
      refs.timer.style.width = (U.clamp((g.endsAt - Date.now()) / (g.windowMs || 6000), 0, 1) * 100) + '%';
    }
  }

  /* ─────────── socket wiring ─────────── */
  // 서버는 공통 state와 개인화 me를 분리해서 보낸다 — 클라이언트에서 합쳐서 사용
  const PERSONAL_GAME_KEYS = ['myRacerId', 'myRacer', 'myResult', 'meAnswer', 'meCorrect', 'meAwarded', 'meScore', 'meRank', 'mePoints', 'meCorrectCount', 'meTotalCorrectMs', 'meLastRank', 'meLastElapsedMs', 'meLastPoints', 'meRoundRank', 'meRoundElapsedMs', 'meRoundPoints', 'myHp', 'myAlive', 'myId', 'myPops', 'meCalls', 'meStarted', 'meStopped', 'meResult', 'meChoice', 'meAlive'];
  function pickPersonal(g) {
    const o = {};
    if (!g) return o;
    for (const k of PERSONAL_GAME_KEYS) if (k in g) o[k] = g[k];
    return o;
  }
  function clearPersonal(g) {
    if (!g) return g;
    const o = Object.assign({}, g);
    for (const k of PERSONAL_GAME_KEYS) delete o[k];
    return o;
  }

  socket.on('meta', (m) => { /* games 메타 (정적 목록) — 필요 시 사용 */ if (m && m.games) window.QRR.gamesMeta = m.games; });
  socket.on('connect', () => { connected = true; if (state) updatePersistent(); });
  socket.on('disconnect', () => { connected = false; if (state) updatePersistent(); });
  socket.on('state', (s) => {
    const prevGame = state && state.settings ? state.settings.game + '|' + state.phase : '';
    const prevGameId = state && state.game ? state.game.id : null;
    const prevMe = state ? state.me : undefined;
    let personal = {};
    if (state && state.game && prevGameId && s.game && s.game.id === prevGameId) personal = pickPersonal(state.game);
    serverOffset = (s.serverNow || Date.now()) - Date.now();
    csTick = null; // 새 state 스냅샷이 이전 tick 보다 최신 — 초성 타이머 기준 초기화
    state = s;
    if (s.me !== undefined) { me = s.me; } else { state.me = prevMe; me = prevMe || null; }
    if (state.game) state.game = Object.assign({}, personal, state.game);
    // reset locals on phase/game change
    const nowKey = s.settings.game + '|' + s.phase;
    if (nowKey !== prevGame) {
      if (s.phase === 'lobby') { local.oxChoice = null; local.csState = ''; local.colorChoice = null; local.tenPhase = ''; local.balloonPops = 0; local.dogCalls = 0; local.lastRoll = null; }
      if (s.settings.game !== (prevGame.split('|')[0])) { local.oxChoice = null; local.csState = ''; local.csMsg = ''; local.colorChoice = null; local.tenPhase = ''; }
    }
    render();
  });
  socket.on('me', (m) => {
    if (!m || !state) return;
    state.me = m.me || null; me = state.me;
    if (m.game) state.game = Object.assign({}, state.game || {}, m.game);
    else if (state.game) state.game = clearPersonal(state.game);
    render();
  });
  socket.on('tick', onTick);
  socket.on('me:tick', onMeTick);
  socket.on('event', (ev) => { if (ev) onEvent(ev.name, ev.data); });
  socket.on('danmaku', showDanmaku);
  socket.on('kicked', () => {
    local.oxChoice = null; local.csState = ''; local.colorChoice = null; local.tenPhase = '';
    $('kickedBanner').classList.remove('hidden');
    toast('호스트가 참가자를 초기화했습니다');
  });

  /* ─────────── init ─────────── */
  function init() {
    $('dmSend').addEventListener('click', () => { const inp = $('dmInput'); sendDanmaku(inp.value); inp.value = ''; });
    $('dmInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const inp = $('dmInput'); sendDanmaku(inp.value); inp.value = ''; inp.blur(); } });
    document.querySelectorAll('.dm-quick').forEach((b) => {
      b.addEventListener('click', () => { sendDanmaku(b.dataset.dm); Q.sfx.click(); });
    });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    requestAnimationFrame(loop);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
