// 출결 날짜별 입력 #/attendance, #/attendance/{YYYY-MM-DD} (교사). STAGE13.md 5절.
// 기본은 전원 출석(자동). 학생을 눌러 예외(결석·지각·조퇴·결과)만 적는다. 따로 확정할 필요 없음.
import { h, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { ymd, parseYmd, addDays } from '../../core/schedule.js';
import { holidayName } from '../../core/holidays.js';
import { KINDS, KIND_LABEL, REASONS, REASON_LABEL, MEMO_MAX, MAX_ITEMS, cleanItems, describeItem, makeCalendar, daySummary, isDate } from './model.js';
import { watchRecords, watchDays, watchClosed, saveRecord, deleteRecord, setExtra, getSettings } from './data.js';
import { iconEl } from '../../core/icons.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const label = (s) => { const d = parseYmd(s); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`; };

export async function attendancePage(el, params, ctx) {
  setTitle('출결');
  const today = ymd(new Date());
  const date = isDate(params.date) ? params.date : today;
  let settings;
  let roster;
  try { [settings, roster] = await Promise.all([getSettings(ctx), ctx.roster()]); } catch (e) { return ctx.reportError(e, '출결 불러오기'); }
  const students = roster.filter((s) => s.active !== false);

  let records = []; let dayDoc = null; let closed = [];
  const dialog = h('dialog', { class: 'ev-dialog att-dialog', id: 'att-dialog' });
  const gridBox = h('div', { class: 'att-grid', id: 'att-grid' });
  const stateBox = h('div', { id: 'att-state' });
  const summary = h('p', { class: 'muted', id: 'att-summary', 'aria-live': 'polite' });
  const quick = h('input', { type: 'number', min: '1', id: 'att-quick', 'aria-label': '번호로 학생 찾기', placeholder: '번호', class: 'att-quick' });

  const calendar = () => makeCalendar({ terms: settings.terms, closed, extra: dayDoc?.extra ? [date] : [] });
  const recOf = (sid) => records.find((r) => r.sid === sid);

  function why(cal) {
    const dow = parseYmd(date).getDay();
    if (cal.isSchoolDay(date)) return '';
    if (dow === 0 || dow === 6) return `${WEEKDAYS[dow]}요일`;
    return holidayName(date) || (closed.includes(date) ? '휴업일' : cal.configured ? '학기 기간 밖' : '');
  }

  function draw() {
    const cal = calendar();
    const off = why(cal);
    const school = cal.isSchoolDay(date);
    stateBox.replaceChildren(...(school ? (dayDoc?.extra ? [h('p', { class: 'muted small' }, '수업한 날로 표시된 날입니다. ', h('button', { type: 'button', class: 'btn small ghost', id: 'att-extra-off', onclick: () => setExtra(ctx, date, false).catch((e) => ctx.reportError(e, '예외 수업일')) }, '표시 풀기'))] : [])
      : [h('div', { class: 'att-off', id: 'att-off' }, h('strong', {}, `수업 없는 날 (${off || '수업일 아님'})`),
        h('p', { class: 'muted small' }, '출결을 적을 수 없습니다. 토요일 등교처럼 실제로 수업한 날이면 아래 버튼으로 수업일로 바꿉니다.'),
        h('button', { type: 'button', class: 'btn small', id: 'att-extra-on', onclick: () => setExtra(ctx, date, true).catch((e) => ctx.reportError(e, '예외 수업일')) }, '그래도 기록(수업한 날)'))]));
    gridBox.hidden = !school;
    gridBox.replaceChildren(...students.map((s) => {
      const rec = recOf(s.sid);
      return h('button', { type: 'button', class: `att-stu${rec ? ' has' : ''}`, dataset: { sid: s.sid }, onclick: () => openForm(s),
        'aria-label': `${s.number}번 ${rec ? rec.items.map((i) => describeItem(i)).join(', ') : '출석'}` },
      h('span', { class: 'att-no' }, s.number),
      h('span', { class: 'att-st' }, rec ? rec.items.map((i) => describeItem(i)).join(' + ') : '✓ 출석'));
    }));
    summary.textContent = school ? `${daySummary(records, students.length)} · 학생 ${students.length}명 · 기록하지 않은 학생은 자동으로 출석입니다` : '';
  }

  // ----- 학생 한 명 입력 창 -----
  function entryBlock(item, title) {
    const kind = h('select', { class: 'att-kind', 'aria-label': `${title} 구분` }, ...KINDS.map((k) => h('option', { value: k, selected: k === item.kind }, KIND_LABEL[k])));
    const reason = h('select', { class: 'att-reason', 'aria-label': `${title} 사유` }, ...REASONS.map((r) => h('option', { value: r, selected: r === item.reason }, REASON_LABEL[r])));
    const memo = h('input', { type: 'text', class: 'att-memo', maxlength: MEMO_MAX, value: item.memo || '', placeholder: '메모(선택) 예: 병원 진료', autocomplete: 'off', 'aria-label': `${title} 메모` });
    const picked = new Set(item.periods || []);
    const periodBox = h('div', { class: 'att-periods' });
    const drawPeriods = () => {
      const k = kind.value;
      periodBox.hidden = k === 'absent';
      periodBox.replaceChildren(h('span', { class: 'small muted' }, k === 'late' ? '몇 교시부터 출석했나요' : k === 'early' ? '몇 교시부터 조퇴했나요' : '빠진 교시'),
        ...Array.from({ length: settings.periods }, (_, i) => i + 1).map((p) => h('button', { type: 'button', class: `chip${picked.has(p) ? ' picked' : ''}`, dataset: { p: String(p) }, 'aria-pressed': String(picked.has(p)), onclick: () => {
          if (k !== 'part') picked.clear();
          if (picked.has(p) && k === 'part') picked.delete(p); else picked.add(p);
          drawPeriods();
        } }, `${p}교시`)));
    };
    kind.addEventListener('change', () => { picked.clear(); drawPeriods(); });
    drawPeriods();
    const el = h('fieldset', { class: 'att-entry' }, h('legend', {}, title),
      h('div', { class: 'row wrap' }, h('label', { class: 'small' }, '구분 ', kind), h('label', { class: 'small' }, '사유 ', reason)), periodBox,
      h('label', { class: 'block small' }, '메모 ', memo));
    return { el, get: () => ({ kind: kind.value, reason: reason.value, periods: [...picked], memo: memo.value }) };
  }

  function openForm(s) {
    const rec = recOf(s.sid);
    const blocks = [];
    const wrap = h('div', { class: 'att-entries' });
    const msg = h('p', { class: 'form-error', role: 'alert', id: 'att-error' });
    const addBtn = h('button', { type: 'button', class: 'btn small', id: 'att-add2' }, '＋ 기록 하나 더 (예: 지각 + 조퇴)');
    const add = (item) => { const b = entryBlock(item, `기록 ${blocks.length + 1}`); blocks.push(b); wrap.append(b.el); addBtn.hidden = blocks.length >= MAX_ITEMS; };
    for (const it of rec?.items?.length ? rec.items : [{ kind: 'absent', reason: 'sick', periods: [], memo: '' }]) add(it);
    addBtn.onclick = () => add({ kind: 'late', reason: 'sick', periods: [], memo: '' });
    addBtn.hidden = blocks.length >= MAX_ITEMS;
    const close = () => dialog.close();
    const form = h('form', { method: 'dialog', onsubmit: async (e) => {
      e.preventDefault();
      const r = cleanItems(blocks.map((b) => b.get()), settings.periods);
      if (!r.ok) { msg.textContent = r.error; return; }
      try { await saveRecord(ctx, date, s.sid, r.value); track('출결 기록'); close(); } catch (err) { ctx.reportError(err, '출결 저장'); }
    } },
    h('h2', {}, `${s.number}번`), h('p', { class: 'muted small' }, `${label(date)} · 예외만 적습니다. 자세한 병명·진단 내용은 적지 마세요.`),
    wrap, addBtn, msg,
    h('div', { class: 'row ev-actions' },
      rec ? h('button', { type: 'button', class: 'btn danger', id: 'att-clear', onclick: async () => {
        try { await deleteRecord(ctx, date, s.sid); track('출결 출석으로 되돌림'); close(); } catch (err) { ctx.reportError(err, '출결 지우기'); }
      } }, '출석으로 되돌리기') : null,
      h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: close }, '취소'), h('button', { type: 'submit', class: 'btn primary', id: 'att-save' }, '저장')));
    dialog.replaceChildren(form);
    dialog.showModal();
  }

  quick.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const s = students.find((x) => x.number === Number(quick.value));
    if (!s) return ctx.toast('그 번호의 학생이 없습니다.', { type: 'warn' });
    quick.value = '';
    if (calendar().isSchoolDay(date)) openForm(s);
  });

  const nav = (n) => go(`#/attendance/${addDays(date, n)}`);
  el.append(
    h('section', { class: 'card' },
      h('div', { class: 'section-head' }, h('h2', {}, '출결'), h('a', { class: 'btn', href: '#/attendance/stats' }, '통계')),
      h('p', { class: 'muted small' }, '공식 출결 기록은 나이스입니다. 이 화면은 나이스에 옮겨 적을 때 참고하는 보조 기록이며, 교사만 볼 수 있습니다.'),
      h('div', { class: 'cal-head' },
        h('button', { type: 'button', class: 'btn small', 'aria-label': '이전 날', onclick: () => nav(-1) }, iconEl('prev', 18)),
        h('h3', { class: 'cal-month', id: 'att-date' }, label(date)),
        h('button', { type: 'button', class: 'btn small', 'aria-label': '다음 날', onclick: () => nav(1) }, iconEl('next', 18)),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => go('#/attendance') }, '오늘'),
        h('input', { type: 'date', value: date, 'aria-label': '날짜 고르기', id: 'att-pick', onchange: (e) => { if (isDate(e.target.value)) go(`#/attendance/${e.target.value}`); } })),
      stateBox,
      h('div', { class: 'row wrap' }, summary, h('span', { class: 'spacer' }), quick),
      gridBox),
    dialog);

  const offs = [
    watchRecords(ctx, date, date, (r) => { records = r; draw(); }),
    watchDays(ctx, date, date, (d) => { dayDoc = d.find((x) => x.id === date) || null; draw(); }),
    watchClosed(ctx, date, date, (c) => { closed = c; draw(); }),
  ];
  draw();
  return () => { offs.forEach((o) => o()); if (dialog.open) dialog.close(); };
}
