'use strict';
/*
 * 🔤 초성 퀴즈 문제 은행 검증 스크립트
 *  실행: node scripts/verify-chosung-bank.js
 *
 *  - 유니코드 한글 음절 초성을 직접 재계산해 모든 문항의 entry.chosung 과 1:1 대조
 *    (초성 인덱스 = Math.floor((code - 0xAC00) / 588))
 *  - 5장르 × 3난이도 × 20문항 = 300문항, 장르·난이도별 정확히 20문항
 *  - 정답 중복 없음, 별칭 충돌 없음, 힌트 비어 있지 않고 정답을 그대로 노출하지 않음
 *  - 초성 문자열 중복 없음(같은 초성으로 두 답이 동시에 정답이 되는 혼란 방지)
 *  - 순위 점수표(1등 100점, 순위별 -1, 최소 10점) 검증
 */
const path = require('path');
const bank = require(path.join(__dirname, '..', 'chosung-bank.js'));

const INITIALS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const EXPECTED_GENRES = { food: '음식', city: '도시', movie: '영화', country: '나라', celebrity: '연예인' };
const EXPECTED_DIFFS = { easy: '하', medium: '중', hard: '상' };

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (extra ? ' — ' + extra : ''));
  console.error('❌ ' + name + (extra ? ' — ' + extra : ''));
}
function computeChosung(text) {
  let out = '';
  for (const ch of String(text)) {
    if (/\s/.test(ch)) continue;
    const code = ch.codePointAt(0);
    if (code < 0xAC00 || code > 0xD7A3) return { ok: false, bad: ch };
    out += INITIALS[Math.floor((code - 0xAC00) / 588)];
  }
  return { ok: true, value: out };
}
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').replace(/[.!?,~'"()[\]…·]/g, '');

const Q = bank.QUESTIONS;
check('총 문항 수 300', Q.length === 300, 'actual=' + Q.length);
check('장르 정의 5개', Object.keys(bank.GENRES).length === 5 && Object.entries(EXPECTED_GENRES).every(([k, v]) => bank.GENRES[k] === v), JSON.stringify(bank.GENRES));
check('난이도 정의 3개', Object.keys(bank.DIFFICULTIES).length === 3 && Object.entries(EXPECTED_DIFFS).every(([k, v]) => bank.DIFFICULTIES[k] === v), JSON.stringify(bank.DIFFICULTIES));

const counts = {};
const ids = new Set();
const answers = new Map();
const aliases = new Map();
const chosungMap = new Map();
let badChosung = 0, badAnswer = 0, badHint = 0, badShape = 0;

for (const e of Q) {
  const label = (e && e.id) || '?';
  if (!e || typeof e !== 'object' || !Array.isArray(e) || false) { /* noop */ }
  if (!e || !e.id || !e.genre || !e.difficulty || !e.answer || !e.hint || !e.chosung) { badShape++; check('항목 필수 필드 ' + label, false, JSON.stringify(e)); continue; }
  check('id 중복 없음 ' + label, !ids.has(e.id), e.id); ids.add(e.id);
  const gk = e.genre + '/' + e.difficulty;
  counts[gk] = (counts[gk] || 0) + 1;

  // 1) 초성 재계산 대조 (공백은 건너뜀, 한글 음절만 허용)
  const computed = computeChosung(e.answer);
  if (!computed.ok) { badAnswer++; check('정답은 한글만 ' + label, false, e.answer + ' bad=' + computed.bad); continue; }
  if (computed.value !== e.chosung) { badChosung++; check('초성 일치 ' + label, false, `${e.answer}: stored=${e.chosung} computed=${computed.value}`); }

  // 2) 정답 중복 없음
  const na = norm(e.answer);
  check('정답 중복 없음 ' + label, !answers.has(na), `${e.answer} ↔ ${answers.get(na)}`);
  answers.set(na, label);

  // 3) 별칭
  if (e.aliases !== undefined) {
    if (!Array.isArray(e.aliases)) check('별칭은 배열 ' + label, false, typeof e.aliases);
    else for (const al of e.aliases) {
      const nal = norm(al);
      check('별칭 형식 ' + label, typeof al === 'string' && nal.length > 0 && nal !== na, String(al));
      check('별칭-정답 충돌 없음 ' + label, !answers.has(nal) || answers.get(nal) === label, al);
      check('별칭 중복 없음 ' + label, !aliases.has(nal), al + ' ↔ ' + aliases.get(nal));
      aliases.set(nal, label);
    }
  }

  // 4) 힌트: 비어 있지 않고 정답 원문을 그대로 포함하지 않음
  if (!String(e.hint).trim()) { badHint++; check('힌트 비어 있지 않음 ' + label, false); }
  check('힌트가 정답을 그대로 노출하지 않음 ' + label, !norm(e.hint).includes(na), e.hint);

  // 5) 초성 충돌 없음
  check('초성 고유 ' + label, !chosungMap.has(e.chosung), `${e.answer}(${e.chosung}) ↔ ${chosungMap.get(e.chosung)}`);
  chosungMap.set(e.chosung, label + ' ' + e.answer);
}

for (const g of Object.keys(EXPECTED_GENRES)) {
  for (const d of Object.keys(EXPECTED_DIFFS)) {
    const k = g + '/' + d;
    check(`장르×난이도 ${k} = 20문항`, counts[k] === 20, 'actual=' + (counts[k] || 0));
  }
}

// 6) 점수표: 1등 100, 2등 99, 3등 98, 91등 10, 92등~ 10, 1000등 10
check('점수표 1등 100점', bank.rankPoints(1) === 100, String(bank.rankPoints(1)));
check('점수표 2등 99점', bank.rankPoints(2) === 99, String(bank.rankPoints(2)));
check('점수표 3등 98점', bank.rankPoints(3) === 98, String(bank.rankPoints(3)));
check('점수표 91등 10점', bank.rankPoints(91) === 10, String(bank.rankPoints(91)));
check('점수표 92등 10점(하한)', bank.rankPoints(92) === 10, String(bank.rankPoints(92)));
check('점수표 1000등 10점(하한)', bank.rankPoints(1000) === 10, String(bank.rankPoints(1000)));
check('normalizeAnswer 공백·대소문자·문장부호 제거', bank.normalizeAnswer('  대한 민국! ') === '대한민국' && bank.normalizeAnswer('LA') === 'la');

console.log(`\n🔤 초성 문제 은행 검증: ${Q.length}문항 · ${Object.keys(EXPECTED_GENRES).length}장르 × ${Object.keys(EXPECTED_DIFFS).length}난이도`);
console.log(`   초성 불일치 ${badChosung} · 비한글 정답 ${badAnswer} · 힌트 문제 ${badHint} · 형식 오류 ${badShape}`);
console.log(`   장르×난이도 분포: ${Object.keys(counts).sort().map((k) => k + '=' + counts[k]).join(', ')}`);
console.log(`   PASS ${pass} / FAIL ${fail}`);
if (fail) { process.exit(1); }
console.log('✅ 모든 초성 문제 은행 검증 통과');
