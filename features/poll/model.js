// 빠른 투표 계산(순수 함수): 보기 정리·집계·퍼센트·CSV. 브라우저·서버 함수 모두에서 쓴다.
export const CODE_LEN = 6;
export const CODE_RE = /^[0-9]{6}$/;
export const QUESTION_MAX = 80;
export const OPTION_MAX = 20;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 4;
export const MEMBER_MAX = 200;
export const SESSION_TTL_MS = 24 * 3600e3;
export const KEEP_DAYS = 30;

/** 자주 쓰는 보기 묶음 */
export const PRESETS = [
  { name: '찬성·반대', options: ['찬성', '반대'] },
  { name: 'O·X', options: ['O', 'X'] },
  { name: '1~4번', options: ['1번', '2번', '3번', '4번'] },
];

const one = (s, max) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max);
export const cleanQuestion = (s) => one(s, QUESTION_MAX);

/** 보기 목록 정리: 빈 칸·겹치는 보기를 빼고 4개까지. 2개 미만이면 null */
export function cleanOptions(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const t = one(raw, OPTION_MAX);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length === OPTIONS_MAX) break;
  }
  return out.length >= OPTIONS_MIN ? out : null;
}

/** 표 한 장이 유효한 보기 번호인가 */
export const validChoice = (n, optionCount) => Number.isInteger(n) && n >= 0 && n < optionCount;

/**
 * votes: [{ choice }] → [{ index, text, count, pct, top }]. pct는 정수 %(합이 100이 되도록 큰 나머지 순으로 맞춤).
 * top: 1등(동점이면 모두 true, 표가 0이면 모두 false)
 */
export function tally(options, votes) {
  const counts = options.map(() => 0);
  for (const v of votes) if (validChoice(v?.choice, options.length)) counts[v.choice] += 1;
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(0, ...counts);
  const raw = counts.map((c) => (total ? (c * 100) / total : 0));
  const pct = raw.map(Math.floor);
  let left = total ? 100 - pct.reduce((a, b) => a + b, 0) : 0;
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; pct[i] += 1; left -= 1; }
  return options.map((text, index) => ({ index, text, count: counts[index], pct: pct[index], top: max > 0 && counts[index] === max }));
}

/** CSV(엑셀에서 열릴 수 있게 BOM, 수식으로 읽히는 글자 방지) */
export function toCsv(rows, question = '') {
  const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const all = [['보기', '표', '비율(%)'], ...rows.map((r) => [r.text, r.count, r.pct])];
  return `﻿${question ? `${cell(question)}\r\n` : ''}${all.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const joinUrl = (origin, code) => `${origin}/v?c=${code}`;
export const prettyJoinCode = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;
