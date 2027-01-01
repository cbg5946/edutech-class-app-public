// 예산 관리 계산(화면·Firebase 없음). STAGE24.md.
// 예산 파일(예산현액 엑셀)을 읽어 항목으로 바꾸고, 항목별 잔액을 계산한다. 금액은 모두 원 단위 정수.

export const NOTE_MAX = 40;
export const MAX_ITEMS = 300;
export const MAX_AMOUNT = 100000000000;   // 1,000억 원

/** 줄바꿈·공백을 없앤 머리글. 뒤의 [목]·(A)·(A-B) 같은 표시도 뗀다 */
export const cleanHeader = (v) => String(v ?? '').replace(/\s+/g, '').replace(/\[목\]/g, '').replace(/\([A-Z][A-Z=+\-]*\)$/, '');
const squash = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** 칸 값 → 정수(원). 쉼표·'원'·빈 칸·'-' 처리. 읽을 수 없으면 null */
export function toWon(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  let s = String(v ?? '').replace(/[\s,원]/g, '');
  if (s === '' || s === '-') return 0;
  const neg = /^\(.*\)$/.test(s);
  if (neg) s = s.slice(1, -1);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return neg ? -n : n;
}

/** 사용자가 입력창에 쓴 금액 → 양의 정수 또는 null */
export function parseAmount(text) {
  const s = String(text ?? '').replace(/[\s,원]/g, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}

export const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;

// ── 엑셀 읽기 ─────────────────────────────────────────
// 계층 표시: [210] → 1. → 가. → 1) → 가) → (1)
const LEVELS = [/^\[\d+\]/, /^\d+\./, /^[가-힣]\./, /^\d+\)/, /^[가-힣]\)/, /^\(\d+\)/];
export function levelOf(text) {
  const t = squash(text);
  const i = LEVELS.findIndex((re) => re.test(t));
  return i < 0 ? -1 : i;
}
const stripMark = (text) => squash(text).replace(LEVELS[levelOf(text)] || /^$/, '').trim();

const GROUP_CARD = '단위과제카드';
const GROUP_DAILY = '일상경비교부액';

/** 머리글 두 줄에서 필요한 열 번호를 찾는다. 못 찾은 열 이름은 missing에 */
export function findColumns(rows) {
  const r0 = rows[0] || []; const r1 = rows[1] || [];
  const width = Math.max(r0.length, r1.length);
  const group = []; let g = '';
  for (let c = 0; c < width; c++) {
    const a = cleanHeader(r0[c]);
    if (a) g = a; else if (!cleanHeader(r1[c])) g = '';
    group[c] = a || g;
  }
  const single = (name) => { for (let c = 0; c < width; c++) if (cleanHeader(r0[c]) === name || cleanHeader(r1[c]) === name) return c; return -1; };
  const grouped = (grp, sub) => { for (let c = 0; c < width; c++) if (group[c] === grp && cleanHeader(r1[c]) === sub) return c; return -1; };
  const cols = {
    name: single('사업항목'), category: single('원가통계비목'), basis: single('산출기초'),
    budget: grouped(GROUP_CARD, '예산현액'), cardUsed: grouped(GROUP_CARD, '원인행위액'),
    grant: grouped(GROUP_DAILY, '교부액'), dailyUsed: grouped(GROUP_DAILY, '원인행위액'),
  };
  const label = { name: '사업항목', category: '원가통계비목', basis: '산출기초', budget: `${GROUP_CARD} > 예산현액`, cardUsed: `${GROUP_CARD} > 원인행위액`, grant: `${GROUP_DAILY} > 교부액`, dailyUsed: `${GROUP_DAILY} > 원인행위액` };
  const missing = Object.keys(cols).filter((k) => cols[k] < 0).map((k) => label[k]);
  return { cols, missing };
}

/**
 * 예산 파일의 2차원 배열 → { ok, items, totals, errors }
 * 1~2행 머리글, 3행 합계. 원가통계비목이 있는 행만 항목. 항목 합계가 3행과 다르면 ok:false.
 * 파일 사용액: 교부액이 있으면 일상경비 원인행위액, 없으면 단위과제카드 원인행위액.
 */
function parseCardSheet(rows) {
  const errors = [];
  if (!Array.isArray(rows) || rows.length < 4) return { ok: false, items: [], totals: null, errors: ['예산 파일이 아닌 것 같습니다. 머리글 2줄, 합계 줄, 예산 줄이 있어야 합니다.'] };
  const { cols, missing } = findColumns(rows);
  if (missing.length) return { ok: false, items: [], totals: null, errors: [`알 수 있는 예산 양식이 아닙니다. 필요한 열을 찾지 못했습니다: ${missing.join(', ')}. (읽을 수 있는 양식: 예산현액 엑셀, 세출예산집행현황목록)`] };

  const num = (row, c) => toWon(row[c]);
  const t = rows[2];
  const totals = { budget: num(t, cols.budget), cardUsed: num(t, cols.cardUsed), dailyUsed: num(t, cols.dailyUsed) };

  const stack = [];   // 단계별 가장 최근 글
  const items = [];
  const seen = new Map();
  const sums = { budget: 0, cardUsed: 0, dailyUsed: 0 };
  for (let r = 3; r < rows.length; r++) {
    const row = rows[r] || [];
    const text = squash(row[cols.name]);
    const lv = levelOf(text);
    if (lv >= 0) { stack.length = lv; stack[lv] = stripMark(text); }
    const category = squash(row[cols.category]);
    if (!category) continue;   // 합계·소계·상위 줄은 더하지 않는다
    if (lv < 0) { errors.push(`${r + 1}행: 사업항목의 계층 표시를 읽지 못했습니다.`); continue; }
    const budget = num(row, cols.budget); const cardUsed = num(row, cols.cardUsed); const grant = num(row, cols.grant); const dailyUsed = num(row, cols.dailyUsed);
    if ([budget, cardUsed, grant, dailyUsed].some((x) => x === null)) { errors.push(`${r + 1}행: 금액을 숫자로 읽지 못했습니다.`); continue; }
    sums.budget += budget; sums.cardUsed += cardUsed; sums.dailyUsed += dailyUsed;
    const project = lv > 3 ? (stack[3] || '') : '';
    const name = (lv > 3 ? stack.slice(4, lv + 1) : [stack[lv]]).filter(Boolean).join(' › ');
    const base = `${project}|${name}|${category}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    items.push({
      order: items.length, key: n > 1 ? `${base}#${n}` : base,
      path: Array.from({ length: lv + 1 }, (_, k) => stack[k] || ''), project, name, category,
      basis: String(row[cols.basis] ?? '').replace(/\r/g, '').trim(), amount: budget,
      fileUsed: grant > 0 ? dailyUsed : cardUsed,
    });
  }
  if (!items.length) errors.push('예산 항목(원가통계비목이 있는 줄)을 찾지 못했습니다.');
  if (items.length > MAX_ITEMS) errors.push(`항목이 ${items.length}개입니다. ${MAX_ITEMS}개까지만 저장할 수 있습니다.`);
  const same = (label, got, want) => { if (want !== null && got !== want) errors.push(`${label} 합계가 맞지 않습니다. 항목을 더하면 ${won(got)}, 파일의 합계 줄은 ${won(want)}입니다.`); };
  same('예산현액', sums.budget, totals.budget);
  same('단위과제카드 원인행위액', sums.cardUsed, totals.cardUsed);
  same('일상경비 원인행위액', sums.dailyUsed, totals.dailyUsed);
  if (totals.budget === null) errors.push('합계 줄(3행)의 예산현액을 읽지 못했습니다.');
  return { ok: !errors.length, items, totals, errors };
}

// ── 세출예산집행현황목록 양식 ──────────────────────────
// 머리글: 세부사업/세부항목/원가통계비목 · 산출내역 · 예산현액(A) · 원인행위액(B) · 집행률 · 예산잔액(A-B). 계층은 첫 열 앞의 공백 수(세부사업 4칸·세부항목 7칸·비목 10칸).
// 합계 줄 바로 아래부터 시작. 가장 아래 단계(자식이 없는 줄)가 예산 항목. 사용액은 원인행위액 하나.
const indentOf = (v) => (/^[\s\u3000]*/.exec(String(v ?? ''))[0]).length;

function findListHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const h = (rows[r] || []).map(cleanHeader);
    const c = {
      name: h.findIndex((x) => x.startsWith('세부사업/') || x === '원가통계비목'), basis: h.indexOf('산출내역'),
      budget: h.findIndex((x) => x === '예산현액'), used: h.findIndex((x) => x === '원인행위액'),
    };
    if (c.name >= 0 && Object.values(c).every((x) => x >= 0)) return { row: r, cols: c };
  }
  return null;
}

function parseListSheet(rows, head) {
  const { cols } = head; const errors = [];
  const totalRow = rows[head.row + 1] || [];
  if (squash(totalRow[cols.name]).replace(/\s/g, '') !== '합계') return { ok: false, items: [], totals: null, errors: ['머리글 아래에서 합계 줄을 찾지 못했습니다.'] };
  const totals = { budget: toWon(totalRow[cols.budget]), used: toWon(totalRow[cols.used]) };
  const data = [];
  for (let r = head.row + 2; r < rows.length; r++) if (squash(rows[r]?.[cols.name])) data.push({ r, row: rows[r] });
  const stack = [];   // [{ indent, text }]
  const items = []; const seen = new Map();
  const sums = { budget: 0, used: 0 };
  data.forEach(({ r, row }, k) => {
    const ind = indentOf(row[cols.name]); const text = squash(row[cols.name]);
    while (stack.length && stack.at(-1).indent >= ind) stack.pop();
    const leaf = !(data[k + 1] && indentOf(data[k + 1].row[cols.name]) > ind);
    if (leaf) {
      const budget = toWon(row[cols.budget]); const used = toWon(row[cols.used]);
      if (budget === null || used === null) { errors.push(`${r + 1}행: 금액을 숫자로 읽지 못했습니다.`); } else {
        sums.budget += budget; sums.used += used;
        const parent = stack.at(-1)?.text || '';
        const basis = String(row[cols.basis] ?? '').replace(/\r/g, '').trim();
        // 비목 이름이 겹치므로 이름은 산출내역(없으면 비목), 비목은 따로 보여 준다. 사업명은 바로 윗단계(세부항목)
        const hasKids = stack.length > 0;
        const project = hasKids ? parent : ''; const name = basis || text; const category = hasKids ? text : '';
        const base = `${project}|${name}|${category}`;
        const n = (seen.get(base) || 0) + 1; seen.set(base, n);
        items.push({ order: items.length, key: n > 1 ? `${base}#${n}` : base, path: [...stack.map((s) => s.text), text], project, name, category: category || '(비목 없음)', basis, amount: budget, fileUsed: used });
      }
    }
    stack.push({ indent: ind, text });
  });
  if (!items.length) errors.push('예산 항목을 찾지 못했습니다.');
  if (items.length > MAX_ITEMS) errors.push(`항목이 ${items.length}개입니다. ${MAX_ITEMS}개까지만 저장할 수 있습니다.`);
  const same = (label, got, want) => { if (want === null) errors.push(`합계 줄의 ${label}을(를) 읽지 못했습니다.`); else if (got !== want) errors.push(`${label} 합계가 맞지 않습니다. 항목을 더하면 ${won(got)}, 파일의 합계 줄은 ${won(want)}입니다.`); };
  same('예산현액', sums.budget, totals.budget);
  same('원인행위액', sums.used, totals.used);
  return { ok: !errors.length, items, totals: { budget: totals.budget }, errors };
}

/** 예산 파일의 2차원 배열 → { ok, items, totals, errors }. 머리글을 보고 양식을 알아서 구분한다 */
export function parseBudgetSheet(rows) {
  if (!Array.isArray(rows) || rows.length < 4) return { ok: false, items: [], totals: null, errors: ['예산 파일이 아닌 것 같습니다. 머리글, 합계 줄, 예산 줄이 있어야 합니다.'] };
  const head = findListHeader(rows);
  return head ? parseListSheet(rows, head) : parseCardSheet(rows);
}

// ── 잔액 ──────────────────────────────────────────────
/** 화면에 보이는 이름: 사업명 · 항목명 */
export const itemLabel = (it) => (it.project ? `${it.project} · ${it.name}` : it.name);

/** 앱에서 차감하는 내역(파일에 이미 반영된 것은 기록만 남기고 뺀다) */
export const counted = (uses) => uses.filter((u) => !u.applied);

export function balanceOf(item, uses) {
  const entered = counted(uses.filter((u) => u.iid === item.id)).reduce((s, u) => s + u.amount, 0);
  return { budget: item.amount, fileUsed: item.fileUsed, entered, balance: item.amount - item.fileUsed - entered };
}

export function summarize(items, uses) {
  const rows = items.map((it) => ({ item: it, ...balanceOf(it, uses) }));
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  return { rows, budget: sum('budget'), fileUsed: sum('fileUsed'), entered: sum('entered'), balance: sum('balance') };
}

/** 입력 점검: 날짜·금액·잔액. exclude는 고치는 내역의 옛 금액(되돌려 놓고 계산) */
export function checkUse({ date, amount, balance, exclude = 0 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(Date.parse(date))) return '날짜를 확인해 주세요.';
  if (!Number.isInteger(amount) || amount < 1) return '금액은 1원 이상의 숫자로 입력해 주세요.';
  const left = balance + exclude;
  if (left <= 0) return `잔액이 없어(${won(left)}) 더 입력할 수 없습니다.`;
  if (amount > left) return `잔액(${won(left)})보다 큰 금액은 저장할 수 없습니다.`;
  return '';
}

/** 새 파일을 올릴 때: 옛 내역을 새 항목에 다시 잇는다. 못 이은 것은 orphans */
export function relink(uses, newItems) {
  const byKey = new Map(newItems.map((i) => [i.key, i]));
  const linked = []; const orphans = [];
  for (const u of uses) {
    const it = byKey.get(u.key);
    if (it) linked.push({ ...u, iid: it.id }); else orphans.push(u);
  }
  return { linked, orphans };
}

export const itemId = (order) => `b${String(order + 1).padStart(3, '0')}`;

/** 백업 CSV: 항목별 현황 + 내역 */
export function budgetCsvRows(items, uses) {
  const s = summarize(items, uses);
  const label = new Map(items.map((i) => [i.id, itemLabel(i)]));
  return [
    ['항목', '비목', '산출기초', '예산액', '파일 사용액', '입력 사용액', '잔액'],
    ...s.rows.map((r) => [itemLabel(r.item), r.item.category, r.item.basis.replace(/\n/g, ' '), r.budget, r.fileUsed, r.entered, r.balance]),
    [],
    ['날짜', '항목', '금액', '메모', '파일 반영'],
    ...uses.slice().sort((a, b) => a.date.localeCompare(b.date)).map((u) => [u.date, label.get(u.iid) || '(연결 안 됨)', u.amount, u.note || '', u.applied ? '반영됨' : '']),
  ];
}
