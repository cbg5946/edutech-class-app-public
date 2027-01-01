// 실시간 퀴즈 계산(순수 함수): 문제 검사·정리, 점수, 순위, CSV, 지도서 글 정리. 브라우저·서버 함수 모두에서 쓴다. 설계: STAGE19.md
export const CODE_LEN = 6;
export const MAX_Q = 20;                 // 한 세트(한 판) 문제 수
export const TEXT_MAX = 120;             // 문제 글
export const CHOICE_MAX = 50;            // 보기 글
export const EXPLAIN_MAX = 100;          // 해설
export const TITLE_MAX = 40;
export const SEC_OPTIONS = [10, 20, 30];
export const SEC_DEFAULT = 20;
export const POINTS_MAX = 1000;          // 정답을 바로 낸 점수
export const POINTS_MIN = 500;           // 정답을 시간 끝에 낸 점수
export const MEMBER_MAX = 200;
export const SESSION_TTL_MS = 24 * 3600e3;
export const STALE_MS = 2 * 864e5;       // 끝내기를 안 누른 판은 새 판을 만들 때 이만큼 지나면 정리
export const SOURCE_MAX = 8000;          // AI에 보내는 지도서 글(저작권·비용)
export const BATCH = 5;                  // AI 한 번에 만드는 문제 수
export const COUNT_OPTIONS = [5, 10, 15];
export const GRADES = [1, 2, 3, 4, 5, 6];
export const SUBJECTS = ['국어', '수학', '사회', '과학', '영어', '도덕', '음악', '미술', '체육', '실과', '창체', '기타'];
export const SHAPES = ['▲', '◆', '●', '■'];

/** 점수: 정답이면 500~1000점(빨리 낼수록 높음), 오답·시간 초과는 0점 */
export function scoreFor(correct, elapsedMs, sec) {
  if (!correct) return 0;
  const t = Math.min(Math.max(Number(elapsedMs) || 0, 0), sec * 1000) / (sec * 1000);
  return Math.round(POINTS_MAX - (POINTS_MAX - POINTS_MIN) * t);
}

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * 문제 하나 검사·정리. 틀리면 null.
 * mc: 보기 4개(서로 다름), ox: 보기는 ['O','X'] 고정. answer: 정답 보기 번호(0부터).
 */
export function normQuestion(q, defSec = SEC_DEFAULT) {
  if (!q || typeof q !== 'object') return null;
  const type = q.type === 'ox' ? 'ox' : 'mc';
  const text = clean(q.text, TEXT_MAX);
  if (!text) return null;
  let choices;
  if (type === 'ox') choices = ['O', 'X'];
  else {
    choices = (Array.isArray(q.choices) ? q.choices : []).slice(0, 4).map((c) => clean(c, CHOICE_MAX));
    if (choices.length !== 4 || choices.some((c) => !c) || new Set(choices).size !== 4) return null;
  }
  const answer = Number(q.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= choices.length) return null;
  const sec = SEC_OPTIONS.includes(Number(q.sec)) ? Number(q.sec) : defSec;
  return { type, text, choices, answer, sec, explain: clean(q.explain, EXPLAIN_MAX) };
}

/** 문제 목록 검사: 돌려줌 { questions, errors:[번호(1부터)] }. 틀린 문제는 errors에만 담고 questions에는 안 넣는다. */
export function normQuestions(list, defSec = SEC_DEFAULT) {
  const questions = [];
  const errors = [];
  (Array.isArray(list) ? list : []).forEach((q, i) => {
    const n = normQuestion(q, defSec);
    if (n) questions.push(n); else errors.push(i + 1);
  });
  return { questions, errors };
}

/** 학생 화면에 보내는 문제(정답·해설 없음) */
export const publicQuestion = (q) => ({ text: q.text, type: q.type, choices: q.choices, sec: q.sec });

/** 같은 문제로 보이는지(생성 중복 제거용) */
export const sameText = (a, b) => clean(a, 200).replace(/[^\p{L}\p{N}]/gu, '') === clean(b, 200).replace(/[^\p{L}\p{N}]/gu, '');

export function addUnique(existing, incoming) {
  const out = [...existing];
  let added = 0;
  for (const q of incoming) {
    if (out.some((e) => sameText(e.text, q.text))) continue;
    out.push(q);
    added += 1;
  }
  return { list: out, added };
}

/** 총 n문제를 BATCH씩 나눈 목록: 10 → [5,5], 7 → [5,2] */
export function splitCounts(n, batch = BATCH) {
  const out = [];
  for (let left = n; left > 0; left -= batch) out.push(Math.min(batch, left));
  return out;
}

/** AI에 보낼 글 정리: 공백 정리, 한도까지만. 돌려줌 { text, cut(잘렸는지) } */
export function prepSource(raw, max = SOURCE_MAX) {
  const t = String(raw ?? '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? { text: t.slice(0, max), cut: true } : { text: t, cut: false };
}

/** 순위: 점수가 같으면 같은 순위(1, 2, 2, 4). rows: [{ id, score, ... }] → 점수순 정렬한 [{ ...row, rank }] */
export function ranked(rows) {
  const sorted = [...rows].sort((a, b) => b.score - a.score || String(a.nick || a.id).localeCompare(String(b.nick || b.id), 'ko', { numeric: true }));
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.score !== sorted[i - 1].score) rank = i + 1;
    return { ...r, rank };
  });
}

/** 보기별 몇 명이 골랐는지 */
export const tally = (answers, n) => {
  const t = Array(n).fill(0);
  for (const a of answers) if (Number.isInteger(a.c) && a.c >= 0 && a.c < n) t[a.c] += 1;
  return t;
};

/** CSV(엑셀에서 열릴 수 있게 BOM, 수식으로 읽히는 글자 방지) */
export function toCsv(rows, title = '') {
  const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const body = [['순위', '번호', '점수', '맞힌 문제'], ...rows.map((r) => [r.rank, r.nick, r.score, r.right ?? 0])];
  return `﻿${title ? `${cell(title)}\r\n` : ''}${body.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const joinUrl = (origin, code) => `${origin}/q?c=${code}`;
export const prettyJoinCode = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** 사용법 시험용 샘플 글(지도서 파일이 없을 때). 직접 쓴 글이며 출판사 저작물이 아니다. */
export const SAMPLE_TEXT = `[샘플] 물의 순환
물은 바다, 강, 호수, 땅속, 공기 중에 있으며 모습을 바꾸면서 계속 돌고 있다. 이것을 물의 순환이라고 한다.
햇빛을 받으면 바다와 강의 물이 수증기로 변하여 공기 중으로 올라가는데, 이 현상을 증발이라고 한다. 식물의 잎에서도 물이 수증기가 되어 나온다.
공기 중의 수증기가 하늘 높은 곳에서 차가워지면 작은 물방울로 변하여 모이는데, 이것이 구름이다. 이 현상을 응결이라고 한다.
구름 속의 물방울이 커지고 무거워지면 비나 눈이 되어 땅으로 떨어진다. 비와 눈처럼 하늘에서 내리는 물을 강수라고 한다.
땅에 내린 물은 강과 바다로 흘러가기도 하고, 땅속으로 스며들어 지하수가 되기도 한다. 지하수는 샘물로 솟아나거나 강으로 흘러간다.
물이 순환하는 동안 물의 양은 거의 변하지 않는다. 물의 순환 덕분에 우리는 마실 물과 농사에 쓸 물을 계속 얻을 수 있다.
한편 겨울에 기온이 매우 낮아지면 구름 속의 수증기가 얼음 알갱이로 변하여 눈이 내린다. 눈이 쌓였다가 봄에 녹으면 다시 강으로 흘러든다.
물을 아껴 쓰고 더럽히지 않는 것은 순환하는 물을 건강하게 지키는 일이다. 양치할 때 컵을 쓰고, 설거지한 물을 함부로 버리지 않도록 한다.`;
