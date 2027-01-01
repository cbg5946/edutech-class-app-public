// 워드클라우드 계산(순수 함수): 단어 정리·참여 번호, 비속어, 집계, 배치, CSV. 브라우저·서버 함수 모두에서 쓴다.
export const CODE_LEN = 6;
export const WORD_MAX = 20;
export const NUM_MAX = 99;   // 참여 번호 1~99(학생 명단 상한과 같음)
export const MAX_PER_MIN = 1;
export const MAX_PER_MAX = 5;
export const MAX_PER_DEFAULT = 3;
export const MEMBER_MAX = 200;
export const QUESTION_MAX = 80;
export const SESSION_TTL_MS = 24 * 3600e3;
export const KEEP_DAYS = 30;   // 교사가 지우지 않아도 새 세션을 만들 때 이만큼 지난 세션은 정리한다
export const CODE_RE = /^[0-9]{6}$/;

/** 글자·숫자·공백만 남기고, 연속 공백은 하나로, 영문은 소문자로. 조사는 떼지 않는다(교사가 합치기로 처리). */
export function normWord(raw) {
  return String(raw ?? '').normalize('NFC').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim().slice(0, WORD_MAX);
}
/** 입력한 번호 → 1~99 정수, 아니면 0 */
export const normNumber = (raw) => { const t = String(raw ?? '').trim(); const n = /^[0-9]{1,2}$/.test(t) ? Number(t) : 0; return n >= 1 && n <= NUM_MAX ? n : 0; };
/** 참여자 표시: 7 → '7번' */
export const numberLabel = (n) => `${n}번`;
/** 참여 번호 중복 검사용 문서 id */
export const joinKey = (n) => String(n);

// 자주 쓰이는 욕설만 담은 짧은 목록. 완벽하지 않아서 교사 화면에서 단어를 눌러 숨기거나 허용할 수 있게 한다.
const BAD = ['시발', '씨발', '씨팔', '시팔', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '지랄', 'ㅈㄹ', '좆', '개새끼', '썅', '염병', '닥쳐', '꺼져', '미친놈', '미친년', '또라이', '걸레', '창녀', '찐따', 'fuck', 'shit', 'bitch', 'dick', 'asshole'];
const squash = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const isBad = (text) => { const t = squash(text); return !!t && BAD.some((b) => t.includes(b)); };

/** 합치기 목록 [{f,t}]을 적용한 단어. 순환·긴 사슬은 5단계에서 멈춘다. */
export function resolveMerge(norm, merges = []) {
  const map = new Map(merges.map((m) => [m.f, m.t]));
  let w = norm;
  for (let i = 0; i < 5 && map.has(w); i++) w = map.get(w);
  return w;
}

/**
 * words: [{ text, gid }] (text는 이미 정리된 단어). 돌려줌: { items, hiddenItems, badItems }
 * 구름에 쓰는 items = 숨기지 않았고, 비속어가 아니거나 교사가 허용한 단어. 많이 나온 순.
 */
export function aggregate(words, { hidden = [], allowed = [], merges = [] } = {}) {
  const hide = new Set(hidden);
  const allow = new Set(allowed);
  const by = new Map();
  for (const w of words) {
    const text = resolveMerge(w.text, merges);
    if (!text) continue;
    const e = by.get(text) || { text, count: 0, gids: new Set(), from: new Set() };
    e.count += 1;
    e.gids.add(w.gid);
    if (w.text !== text) e.from.add(w.text);
    by.set(text, e);
  }
  const items = [], hiddenItems = [], badItems = [];
  for (const e of by.values()) {
    const bad = isBad(e.text) && !allow.has(e.text);
    if (hide.has(e.text)) hiddenItems.push(e);
    else if (bad) badItems.push(e);
    else items.push(e);
  }
  const order = (a, b) => b.count - a.count || a.text.localeCompare(b.text, 'ko');
  return { items: items.sort(order), hiddenItems: hiddenItems.sort(order), badItems: badItems.sort(order) };
}

export const PALETTE = ['#08872b', '#0055d5', '#b45309', '#7a3fb0', '#c62828', '#00796b', '#455a64', '#c2185b'];
const hashStr = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
export const colorOf = (text) => PALETTE[hashStr(text) % PALETTE.length];
/** 밤 테마(어두운 바탕)에서 쓰는 같은 계열의 밝은 색. PALETTE와 순서가 같다 */
export const PALETTE_DARK = ['#6fd08a', '#8ab8ff', '#f0a46b', '#c9a0f0', '#ff9a94', '#5fcabb', '#b4c3cb', '#ff94bb'];
export const darkOf = (color) => PALETTE_DARK[PALETTE.indexOf(color)] || '#ece6d6';

/**
 * 구름 배치. items: [{text,count}] 많이 나온 순. measure(text, size) → 가로 길이(px).
 * 가운데에서 나선형으로 퍼지며 겹치지 않는 자리를 찾는다. 같은 입력이면 같은 결과(단어가 늘어도 큰 단어 자리가 거의 안 바뀐다).
 * 돌려줌: [{ text, count, size, x, y, w, h, color }] (x·y는 왼쪽 위), 못 넣은 단어는 빠진다.
 */
export function layoutCloud(items, W, H, measure, opts = {}) {
  if (!items.length) return [];
  // 단어가 많아 다 못 넣으면 글자를 15%씩 줄여 다시 배치한다(작은 단어까지 모두 보이게). 끝까지 안 되면 들어간 것만.
  let best = [];
  for (let k = 1; k > 0.2; k *= 0.85) {
    const r = placeAll(items, W, H, measure, opts, k);
    if (r.length > best.length) best = r;
    if (r.length === items.length) break;
  }
  return best;
}

function placeAll(items, W, H, measure, { minSize = Math.max(16, Math.round(H / 20)), maxSize = Math.max(32, Math.min(H / 4, W / 6)), pad = 6 }, k) {
  const top = items[0].count;
  const low = items[items.length - 1].count;
  const sizeFor = (c) => k * (top === low ? (minSize + maxSize) / 2 : minSize + (maxSize - minSize) * Math.sqrt((c - low) / (top - low)));
  const placed = [];
  const hit = (r) => placed.some((p) => r.x < p.x + p.w + pad && r.x + r.w + pad > p.x && r.y < p.y + p.h + pad && r.y + r.h + pad > p.y);
  for (const it of items) {
    const size = Math.max(12, Math.round(sizeFor(it.count)));
    const w = measure(it.text, size);
    const h = Math.round(size * 1.2);
    if (w > W || h > H) continue;
    const stretch = W / H;   // 가로가 긴 화면이므로 나선의 x 방향을 늘린다
    for (let t = 0; t < 2500; t += 1) {
      const ang = t * 0.35 + (hashStr(it.text) % 7);
      const rad = 1.6 * Math.sqrt(t) * (size / 6);
      const x = W / 2 + Math.cos(ang) * rad * stretch - w / 2;
      const y = H / 2 + Math.sin(ang) * rad - h / 2;
      if (x < 0 || y < 0 || x + w > W || y + h > H) continue;
      const r = { x, y, w, h };
      if (!hit(r)) { placed.push({ ...r, text: it.text, count: it.count, size, color: colorOf(it.text) }); break; }
    }
  }
  return placed;
}

/** CSV(엑셀에서 열릴 수 있게 BOM, 수식으로 읽히는 글자 방지) */
export function toCsv(items, question = '') {
  const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const rows = [['단어', '횟수'], ...items.map((i) => [i.text, i.count])];
  return `﻿${question ? `${cell(question)}\r\n` : ''}${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

export const joinUrl = (origin, code) => `${origin}/w?c=${code}`;
export const prettyJoinCode = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;
