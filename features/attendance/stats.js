// 출결 통계 #/attendance/stats (교사): 월·학기·직접 기간 학생별 표, 누적 결석 경고, CSV. STAGE13.md 7·8절.
import { h, setTitle } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { toCsv, csvFileName, download } from '../../core/backup.js';
import { ymd, addDays } from '../../core/schedule.js';
import { computeStats, warningsFor, makeCalendar, csvRows, noteFor, monthRange, monthOf, shiftMonth, describeItem, sum3, isDate } from './model.js';
import { watchRecords, watchDays, watchClosed, getSettings, deleteRange } from './data.js';
import { ask } from '../../core/ask.js';
import { iconEl } from '../../core/icons.js';

const num = (n) => (n ? String(n) : '·');

export async function attendanceStatsPage(el, _p, ctx) {
  setTitle('출결 통계');
  const today = ymd(new Date());
  let settings; let roster;
  try { [settings, roster] = await Promise.all([getSettings(ctx), ctx.roster()]); } catch (e) { return ctx.reportError(e, '출결 통계 불러오기'); }
  const students = roster.slice().sort((a, b) => (a.active === false) - (b.active === false) || a.number - b.number);

  const termsOk = settings.terms.map((t, i) => ({ ...t, i })).filter((t) => t.start && t.end);
  const defaultTerm = termsOk.find((t) => today >= t.start && today <= t.end) || termsOk.at(-1);
  let mode = 'month';   // month | term | custom
  let month = monthOf(today);
  let termIdx = defaultTerm?.i ?? 0;
  let custom = { from: addDays(today, -29), to: today };
  let records = []; let days = []; let closed = [];
  let offs = [];
  let selected = null;
  let showMemo = false;

  const range = () => {
    if (mode === 'month') return monthRange(month);
    if (mode === 'term') { const t = settings.terms[termIdx]; return t?.start ? { from: t.start, to: t.end } : monthRange(month); }
    return custom;
  };

  const head = h('div', { id: 'stats-head' });
  const notes = h('div', { id: 'stats-notes' });
  const tableBox = h('div', { class: 'table-wrap', id: 'stats-table' });
  const detail = h('div', { id: 'stats-detail' });
  const csvMemoInfo = h('input', { type: 'checkbox', id: 'csv-notes' });
  const csvMemo = h('input', { type: 'checkbox', id: 'csv-memo' });

  function drawHead() {
    const modeSel = h('select', { id: 'stats-mode', 'aria-label': '기간 방식', onchange: (e) => { mode = e.target.value; reload(); } },
      h('option', { value: 'month', selected: mode === 'month' }, '월별'), h('option', { value: 'term', selected: mode === 'term' }, '학기별'), h('option', { value: 'custom', selected: mode === 'custom' }, '직접 기간'));
    const controls = mode === 'month' ? [
      h('button', { type: 'button', class: 'btn small', 'aria-label': '이전 달', onclick: () => { month = shiftMonth(month, -1); reload(); } }, iconEl('prev', 18)),
      h('strong', { id: 'stats-label' }, `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`),
      h('button', { type: 'button', class: 'btn small', 'aria-label': '다음 달', onclick: () => { month = shiftMonth(month, 1); reload(); } }, iconEl('next', 18))]
      : mode === 'term' ? [h('select', { id: 'stats-term', 'aria-label': '학기', onchange: (e) => { termIdx = Number(e.target.value); reload(); } },
        ...[0, 1].map((i) => h('option', { value: String(i), selected: i === termIdx, disabled: !settings.terms[i].start }, `${i + 1}학기${settings.terms[i].start ? ` (${settings.terms[i].start.slice(5)}~${settings.terms[i].end.slice(5)})` : ' (설정 없음)'}`)))]
        : [h('input', { type: 'date', id: 'stats-from', value: custom.from, 'aria-label': '시작일', onchange: (e) => { if (isDate(e.target.value) && e.target.value <= custom.to) { custom.from = e.target.value; reload(); } } }), ' ~ ',
          h('input', { type: 'date', id: 'stats-to', value: custom.to, 'aria-label': '끝나는 날', onchange: (e) => { if (isDate(e.target.value) && e.target.value >= custom.from) { custom.to = e.target.value; reload(); } } })];
    head.replaceChildren(h('div', { class: 'row wrap' }, modeSel, ...controls));
  }

  function draw() {
    const { from, to } = range();
    const end = to < today ? to : today;
    const cal = makeCalendar({ terms: settings.terms, closed, extra: days.filter((d) => d.extra).map((d) => d.id) });
    const inRange = records.filter((r) => r.date >= from && r.date <= to);
    const shown = students.filter((s) => s.active !== false || inRange.some((r) => r.sid === s.sid));
    const stats = computeStats({ students: shown, records: inRange, from, to, cal, today, lateToAbsent: settings.lateToAbsent });
    const warns = warningsFor({ records, sids: shown.map((s) => s.sid), cal, terms: settings.terms, upTo: end, settings });

    notes.replaceChildren(
      ...(cal.configured ? [] : [h('p', { class: 'warn-text small', id: 'stats-noterm' }, '학기 기간이 설정되지 않아 방학이 수업일에 들어갈 수 있습니다. ', h('a', { class: 'tap-link', href: '#/settings' }, '설정'), '에서 1·2학기 기간을 넣으세요.')]),
      h('p', { class: 'muted small' }, `수업일수 ${stats.days}일(오늘까지, 주말·공휴일·휴업일 제외). 기록하지 않은 학생은 모두 출석으로 계산했습니다. 공식 기록은 나이스입니다.`),
      ...(warns.size ? [h('p', { class: 'warn-text', id: 'stats-warnline' }, `누적 결석 기준을 넘은 학생 ${warns.size}명: ${shown.filter((s) => warns.has(s.sid)).map((s) => `${s.number}번`).join(', ')} (설정한 참고 기준이며 학교 규정이 아닙니다)`)] : []));

    const th = (t, extra = {}) => h('th', extra, t);
    const l2a = settings.lateToAbsent;
    const thead = h('thead', {},
      h('tr', {}, th('번호', { rowspan: 2 }), th('수업일수', { rowspan: 2 }), th('출석일수', { rowspan: 2 }),
        th('결석', { colspan: 3 }), th('출석인정 결석', { rowspan: 2 }), th('지각', { colspan: 3 }), th('조퇴', { colspan: 3 }), th('결과', { colspan: 3 }), th('출석인정 지각·조퇴·결과', { rowspan: 2 }),
        ...(l2a ? [th('환산 결석(3회=1일)', { rowspan: 2 })] : []), th('경고', { rowspan: 2 })),
      h('tr', {}, ...Array(4).fill(['질병', '미인정', '기타']).flat().map((t) => th(t))));
    const tr = (s, r) => h('tr', { class: s.active === false ? 'inactive' : '', dataset: { sid: s.sid }, onclick: () => { selected = s.sid; drawDetail(); } },
      h('td', {}, s.number, s.active === false ? h('span', { class: 'muted small' }, ' (비활성)') : ''), h('td', {}, r.days), h('td', {}, r.present),
      ...['absent'].flatMap((k) => [r[k].sick, r[k].unexcused, r[k].other].map((n) => h('td', { class: n ? 'att-n' : '' }, num(n)))),
      h('td', {}, num(r.approvedAbsent)),
      ...['late', 'early', 'part'].flatMap((k) => [r[k].sick, r[k].unexcused, r[k].other].map((n) => h('td', { class: n ? 'att-n' : '' }, num(n)))),
      h('td', {}, num(r.approvedPart)), ...(l2a ? [h('td', {}, num(r.converted))] : []),
      h('td', {}, ...(warns.get(s.sid) || []).map((w) => h('span', { class: `att-warn ${w.level}` }, w.text))));
    const t = stats.total;
    const foot = h('tfoot', {}, h('tr', {}, h('td', { colspan: 2 }, '합계'), h('td', {}, t.days), h('td', {}, ''),
      ...['absent'].flatMap((k) => [t[k].sick, t[k].unexcused, t[k].other].map((n) => h('td', {}, num(n)))), h('td', {}, num(t.approvedAbsent)),
      ...['late', 'early', 'part'].flatMap((k) => [t[k].sick, t[k].unexcused, t[k].other].map((n) => h('td', {}, num(n)))), h('td', {}, num(t.approvedPart)),
      ...(l2a ? [h('td', {}, num(t.converted))] : []), h('td', {}, '')));
    tableBox.replaceChildren(h('table', { class: 'roster att-table' }, thead, h('tbody', {}, ...shown.map((s, i) => tr(s, stats.rows[i]))), foot));
    draw.last = { stats, warns, shown, inRange, from, to };
    drawDetail();
  }

  function drawDetail() {
    const L = draw.last;
    if (!L || !selected) return detail.replaceChildren();
    const s = students.find((x) => x.sid === selected);
    const mine = L.inRange.filter((r) => r.sid === selected).sort((a, b) => a.date.localeCompare(b.date));
    detail.replaceChildren(h('section', { class: 'card', id: 'stats-student' },
      h('div', { class: 'section-head' }, h('h3', {}, `${s.number}번 기록`), h('button', { type: 'button', class: 'btn small ghost', onclick: () => { selected = null; drawDetail(); } }, '닫기')),
      h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'stats-showmemo', checked: showMemo, onchange: (e) => { showMemo = e.target.checked; drawDetail(); } }), ' 메모 보기(건강·가정 사정이 적혀 있을 수 있어 기본은 숨김)'),
      mine.length ? h('ul', { class: 'att-list' }, ...mine.map((r) => h('li', {}, h('a', { href: `#/attendance/${r.date}` }, r.date.slice(5)), ' ', r.items.map((i) => describeItem(i, { memo: showMemo })).join(' + '))))
        : h('p', { class: 'muted' }, '이 기간에 기록이 없습니다(전원 출석 기본).')));
  }

  async function exportCsv() {
    const L = draw.last;
    if (!L) return;
    const withNotes = csvMemoInfo.checked;
    const withMemo = withNotes && csvMemo.checked;
    if (!(await ask(`출결 CSV에는 학생별 결석·지각 정보${withNotes ? '와 기록 내용' : ''}가 들어 있습니다. 건강 관련 민감 정보이니 나이스에 옮긴 뒤 안전하게 보관·삭제하세요. 내려받을까요?`, { ok: '내려받기' }))) return;
    const notesMap = withNotes ? new Map(L.shown.map((s) => [s.sid, noteFor(L.inRange, s.sid, { memo: withMemo })])) : null;
    const rows = csvRows({ students: L.shown, stats: L.stats, warns: L.warns, lateToAbsent: settings.lateToAbsent, notes: notesMap });
    download(csvFileName(`attendance_${L.from.slice(0, 7)}`), toCsv(rows));
    track('출결 CSV 내려받기');
  }

  async function reload() {
    offs.forEach((o) => o());
    drawHead();
    const { from, to } = range();
    const end = to < today ? to : today;
    const tIdx = settings.terms.findIndex((t) => t.start && end >= t.start && end <= t.end);
    const wFrom = tIdx >= 0 ? settings.terms[tIdx].start : addDays(end, -180);
    const f = wFrom < from ? wFrom : from;
    offs = [watchRecords(ctx, f, to, (r) => { records = r; draw(); }), watchDays(ctx, f, to, (d) => { days = d; draw(); }), watchClosed(ctx, f, to, (c) => { closed = c; draw(); })];
    draw();
  }

  async function removeRange() {
    const { from, to } = range();
    if (!(await ask(`${from} ~ ${to}의 출결 기록과 확정 표시를 모두 지웁니다. 나이스에 옮겨 적은 뒤에만 지우세요. 되돌릴 수 없습니다. 계속할까요?`, { ok: '지우기', danger: true }))) return;
    try { const n = await deleteRange(ctx, from, to); track('출결 기간 삭제'); ctx.toast(`${n}개를 지웠습니다.`); } catch (e) { ctx.reportError(e, '출결 삭제'); }
  }

  el.append(
    h('section', { class: 'card' },
      h('div', { class: 'section-head' }, h('h2', {}, '출결 통계'), h('a', { class: 'btn', href: '#/attendance' }, '오늘 출결')),
      head, notes, tableBox,
      h('p', { class: 'muted small' }, '학생 줄을 누르면 그 학생의 날짜별 기록이 열립니다. 경고는 그 학기 누적(학기 설정이 없으면 최근 180일) 기준입니다.'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn', id: 'stats-csv', onclick: exportCsv }, 'CSV(엑셀) 내려받기'),
        h('label', { class: 'small' }, csvMemoInfo, ' 날짜별 기록도 넣기'),
        h('label', { class: 'small' }, csvMemo, ' 메모도 넣기'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn danger small', id: 'stats-delete', onclick: removeRange }, '이 기간 기록 지우기'))),
    detail);
  reload();
  return () => offs.forEach((o) => o());
}
