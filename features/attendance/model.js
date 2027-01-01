// 13단계 출결 기록·통계 계산 (순수 함수, 화면·테스트 공용). STAGE13.md.
// 공식 출결 기록은 나이스다. 여기 숫자는 나이스에 옮겨 적을 때 참고하는 보조 기록이다.
import { ymd, parseYmd, addDays } from '../../core/schedule.js';
import { holidayName } from '../../core/holidays.js';

export const KINDS = ['absent', 'late', 'early', 'part'];
export const KIND_LABEL = { absent: '결석', late: '지각', early: '조퇴', part: '결과' };
export const REASONS = ['sick', 'unexcused', 'other', 'approved'];
export const REASON_LABEL = { sick: '질병', unexcused: '미인정', other: '기타', approved: '출석인정' };
/** 통계표에 가르는 사유(출석인정은 따로 센다) */
export const COUNT_REASONS = ['sick', 'unexcused', 'other'];
export const MEMO_MAX = 50;
export const MAX_ITEMS = 2;   // 하루에 학생당 기록 2건까지(예: 지각 + 조퇴)

export const DEFAULT_SETTINGS = {
  periods: 6,                                            // 하루 교시 수(4~8)
  terms: [{ start: '', end: '' }, { start: '', end: '' }],   // 1·2학기 기간
  streak: 3,                                             // 연속 결석 일수
  unexcused: 3,                                          // 미인정 결석 누적 일수
  total: 10,                                             // 전체 결석 누적 일수(경고)
  totalCaution: 7,                                       // 전체 결석 누적 일수(주의)
  late: 6,                                               // 지각·조퇴·결과 누적 횟수
  lateToAbsent: false,                                   // 지각·조퇴·결과 3회 = 결석 1일 환산 열 보이기
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && ymd(parseYmd(s)) === s;
const int = (v, lo, hi, d) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export function normSettings(raw = {}) {
  const r = raw || {};
  const d = DEFAULT_SETTINGS;
  const terms = [0, 1].map((i) => {
    const t = r.terms?.[i] || {};
    return isDate(t.start) && isDate(t.end) && t.start <= t.end ? { start: t.start, end: t.end } : { start: '', end: '' };
  });
  const total = int(r.total, 1, 200, d.total);
  return {
    periods: int(r.periods, 4, 8, d.periods), terms,
    streak: int(r.streak, 1, 30, d.streak), unexcused: int(r.unexcused, 1, 100, d.unexcused),
    total, totalCaution: Math.min(int(r.totalCaution, 1, 200, d.totalCaution), total),
    late: int(r.late, 1, 200, d.late), lateToAbsent: r.lateToAbsent === true,
  };
}

// ----- 기록 입력 검사 -----

/** items: [{kind, reason, periods, memo}] 1~2건. 맞으면 { ok, value: 정리된 items }, 아니면 { ok: false, error } */
export function cleanItems(items, periods = DEFAULT_SETTINGS.periods) {
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) return { ok: false, error: `기록은 하루에 1~${MAX_ITEMS}건입니다.` };
  const out = [];
  for (const it of items) {
    if (!KINDS.includes(it?.kind)) return { ok: false, error: '구분(결석·지각·조퇴·결과)을 고르세요.' };
    if (!REASONS.includes(it?.reason)) return { ok: false, error: '사유를 고르세요.' };
    const memo = String(it.memo ?? '').trim().replace(/\s+/g, ' ');
    if ([...memo].length > MEMO_MAX) return { ok: false, error: `메모는 ${MEMO_MAX}자까지입니다.` };
    let ps = [];
    if (it.kind !== 'absent') {
      ps = [...new Set((it.periods || []).map(Number))].sort((a, b) => a - b);
      if (!ps.length || ps.some((p) => !Number.isInteger(p) || p < 1 || p > periods)) return { ok: false, error: `${KIND_LABEL[it.kind]}은 교시를 1~${periods} 사이에서 고르세요.` };
      if (it.kind !== 'part' && ps.length !== 1) return { ok: false, error: `${KIND_LABEL[it.kind]}은 교시를 하나만 고릅니다.` };
    }
    out.push({ kind: it.kind, reason: it.reason, periods: ps, memo });
  }
  if (out.length === 2) {
    if (out[0].kind === out[1].kind) return { ok: false, error: '같은 구분을 두 번 적을 수 없습니다.' };
    if (out.some((x) => x.kind === 'absent')) return { ok: false, error: '결석과 다른 기록을 같은 날 함께 적을 수 없습니다.' };
  }
  out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  return { ok: true, value: out };
}

export const recordId = (date, sid) => `${date}_${sid}`;

/** 한 건 설명: '결석·질병', '지각 3교시부터·기타', '결과 2·3교시·미인정' */
export function describeItem(it, { memo = false } = {}) {
  const k = KIND_LABEL[it.kind];
  const p = it.kind === 'absent' || !it.periods?.length ? '' : it.kind === 'part' ? ` ${it.periods.join('·')}교시` : ` ${it.periods[0]}교시${it.kind === 'late' ? '부터 출석' : '부터 조퇴'}`;
  return `${k}${p}·${REASON_LABEL[it.reason]}${memo && it.memo ? ` “${it.memo}”` : ''}`;
}

// ----- 수업일 -----

/** terms: 설정, closed: 휴업일 날짜 배열, extra: 예외 수업일 배열. 돌려줌: { isSchoolDay(date), termIndex(date) } */
export function makeCalendar({ terms = [], closed = [], extra = [] } = {}) {
  const closedSet = new Set(closed);
  const extraSet = new Set(extra);
  const real = terms.filter((t) => t?.start && t?.end);
  const termIndex = (date) => terms.findIndex((t) => t?.start && t?.end && date >= t.start && date <= t.end);
  return {
    configured: real.length > 0,
    termIndex,
    isSchoolDay(date) {
      if (extraSet.has(date)) return true;
      const dow = parseYmd(date).getDay();
      if (dow === 0 || dow === 6) return false;
      if (holidayName(date) || closedSet.has(date)) return false;
      return real.length ? termIndex(date) >= 0 : true;
    },
  };
}

/** from~to(포함) 사이 수업일 배열. 최대 400일 */
export function schoolDaysBetween(cal, from, to) {
  const out = [];
  for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n += 1) if (cal.isSchoolDay(d)) out.push(d);
  return out;
}

// ----- 통계 -----

const zero3 = () => ({ sick: 0, unexcused: 0, other: 0 });
export function emptyRow(sid) {
  return { sid, days: 0, present: 0, absent: zero3(), approvedAbsent: 0, late: zero3(), early: zero3(), part: zero3(), approvedPart: 0, converted: 0 };
}
export const sum3 = (o) => o.sick + o.unexcused + o.other;
export const absentDays = (row) => sum3(row.absent);

/**
 * students: [{sid}] / records: [{date,sid,items}] / 기간 from~to (오늘까지만 센다)
 * 기록(예외)이 없는 학생·날은 모두 출석으로 계산한다(자동 출석).
 * 돌려줌: { rows: 학생 순서 배열, total, days }
 */
export function computeStats({ students, records, from, to, cal, today, lateToAbsent = false }) {
  const end = to < today ? to : today;
  const days = end >= from ? schoolDaysBetween(cal, from, end) : [];
  const daySet = new Set(days);
  const bySid = new Map(students.map((s) => [s.sid, emptyRow(s.sid)]));
  for (const row of bySid.values()) { row.days = days.length; }
  for (const rec of records) {
    const row = bySid.get(rec.sid);
    if (!row || !daySet.has(rec.date)) continue;
    for (const it of rec.items || []) {
      if (it.reason === 'approved') { if (it.kind === 'absent') row.approvedAbsent += 1; else row.approvedPart += 1; continue; }
      if (it.kind === 'absent') row.absent[it.reason] += 1;
      else row[it.kind][it.reason] += 1;
    }
  }
  for (const row of bySid.values()) {
    row.present = row.days - absentDays(row);
    if (lateToAbsent) row.converted = COUNT_REASONS.reduce((n, r) => n + Math.floor((row.late[r] + row.early[r] + row.part[r]) / 3), 0);
  }
  const rows = students.map((s) => bySid.get(s.sid));
  const total = emptyRow('total');
  total.days = days.length;
  for (const r of rows) {
    total.present += r.present; total.approvedAbsent += r.approvedAbsent; total.approvedPart += r.approvedPart; total.converted += r.converted;
    for (const k of ['absent', 'late', 'early', 'part']) for (const x of COUNT_REASONS) total[k][x] += r[k][x];
  }
  return { rows, total, days: days.length };
}

// ----- 누적 결석 경고 -----

/**
 * upTo 날짜까지 그 학기(upTo가 속한 학기, 학기 설정이 없으면 최근 180일)의 누적을 본다.
 * 돌려줌: Map<sid, [{ key, level: 'warn'|'caution', text }]> (경고 없는 학생은 없음)
 */
export function warningsFor({ records, sids, cal, terms = [], upTo, settings }) {
  const ti = cal.termIndex(upTo);
  const from = ti >= 0 ? terms[ti].start : addDays(upTo, -180);
  const days = schoolDaysBetween(cal, from, upTo);
  const daySet = new Set(days);
  const per = new Map(sids.map((s) => [s, { abs: new Set(), unex: 0, late: 0 }]));
  for (const rec of records) {
    const p = per.get(rec.sid);
    if (!p || !daySet.has(rec.date)) continue;
    for (const it of rec.items || []) {
      if (it.reason === 'approved') continue;
      if (it.kind === 'absent') { p.abs.add(rec.date); if (it.reason === 'unexcused') p.unex += 1; } else p.late += 1;
    }
  }
  const out = new Map();
  for (const [sid, p] of per) {
    const w = [];
    let run = 0; let best = 0;
    for (const d of days) { if (p.abs.has(d)) { run += 1; best = Math.max(best, run); } else run = 0; }
    if (best >= settings.streak) w.push({ key: 'streak', level: 'warn', text: `연속 결석 ${best}일` });
    if (p.unex >= settings.unexcused) w.push({ key: 'unexcused', level: 'warn', text: `미인정 결석 ${p.unex}일` });
    if (p.abs.size >= settings.total) w.push({ key: 'total', level: 'warn', text: `결석 누적 ${p.abs.size}일` });
    else if (p.abs.size >= settings.totalCaution) w.push({ key: 'total', level: 'caution', text: `결석 누적 ${p.abs.size}일(주의)` });
    if (p.late >= settings.late) w.push({ key: 'late', level: 'warn', text: `지각·조퇴·결과 ${p.late}회` });
    if (w.length) out.set(sid, w);
  }
  return out;
}

// ----- 기간 -----

/** 'YYYY-MM' → { from, to } */
export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
}
export const monthOf = (date) => date.slice(0, 7);
export function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ----- CSV (나이스 출결상황 열 순서) -----

export const csvHeader = (lateToAbsent, memos) => [
  '번호', '수업일수', '출석일수',
  '결석 질병', '결석 미인정', '결석 기타', '출석인정 결석',
  '지각 질병', '지각 미인정', '지각 기타', '조퇴 질병', '조퇴 미인정', '조퇴 기타', '결과 질병', '결과 미인정', '결과 기타',
  '출석인정 지각·조퇴·결과', ...(lateToAbsent ? ['환산 결석(3회=1일)'] : []), '경고', ...(memos ? ['기록(날짜 구분·사유·교시 메모)'] : []),
];

export function rowCells(r) {
  return [r.days, r.present, r.absent.sick, r.absent.unexcused, r.absent.other, r.approvedAbsent,
    r.late.sick, r.late.unexcused, r.late.other, r.early.sick, r.early.unexcused, r.early.other, r.part.sick, r.part.unexcused, r.part.other, r.approvedPart];
}

/** students: [{sid, number, active}], stats: computeStats 결과, warns: warningsFor 결과, notes: Map<sid, 글> */
export function csvRows({ students, stats, warns, lateToAbsent, notes = null }) {
  const head = csvHeader(lateToAbsent, !!notes);
  const body = students.map((s, i) => {
    const r = stats.rows[i];
    return [s.active === false ? `${s.number} (비활성)` : s.number, r.days, r.present, ...rowCells(r).slice(2),
      ...(lateToAbsent ? [r.converted] : []), (warns.get(s.sid) || []).map((w) => w.text).join(' / '), ...(notes ? [notes.get(s.sid) || ''] : [])];
  });
  const t = stats.total;
  const totalRow = ['합계', t.days, '', ...rowCells(t).slice(2), ...(lateToAbsent ? [t.converted] : []), '', ...(notes ? [''] : [])];
  return [head, ...body, totalRow];
}

/** 학생 한 명의 기록 글(날짜 순): '12-03 결석·질병 / 12-10 지각 3교시부터 출석·기타 “병원”' */
export function noteFor(records, sid, { memo = false } = {}) {
  return records.filter((r) => r.sid === sid).sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => `${r.date.slice(5)} ${r.items.map((it) => describeItem(it, { memo })).join(' + ')}`).join(' / ');
}

/** 전체 백업 CSV 행(날짜·번호 순, 기록 하루치마다 한 줄, 메모 포함). numberOf: sid → 번호 */
export function allRecordRows(records, numberOf) {
  const rows = [['날짜', '번호', '기록']];
  for (const r of records.slice().sort((a, b) => a.date.localeCompare(b.date) || numberOf(a.sid) - numberOf(b.sid))) rows.push([r.date, numberOf(r.sid), (r.items || []).map((it) => describeItem(it, { memo: true })).join(' + ')]);
  return rows;
}

/** 그날의 요약 글: '결석 1 · 지각 2' (기록 없으면 '전원 출석') */
export function daySummary(records, activeCount) {
  const n = { absent: 0, late: 0, early: 0, part: 0 };
  const sids = new Set();
  for (const r of records) { sids.add(r.sid); for (const it of r.items || []) n[it.kind] += 1; }
  const parts = KINDS.filter((k) => n[k]).map((k) => `${KIND_LABEL[k]} ${n[k]}`);
  return parts.length ? `${parts.join(' · ')}` : activeCount ? '전원 출석' : '';
}
