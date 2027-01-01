// 홈의 "이번 주·다음 주 할 일": 2주치(일~토) 달력 일정 + 날짜 없는 개인 할 일. 좁은 화면은 주별 두 칸, 넓은 화면은 한 칸에 합쳐 보인다. 일정은 events.done, 개인 할 일은 weekTodos/{id}로 완료를 저장한다. 교사 전용.
// weekTodos/{자동 ID} = { title(1~40자), week:'YYYY-MM-DD'(그 주 일요일, 다음 주 할 일은 다음 주 일요일), done:boolean, createdAt }
import { h, keepView } from './ui.js';
import { ask } from './ask.js';
import { createPicker } from './picklist.js';
import { track } from './errors.js';
import { holidayName } from './holidays.js';
import { iconEl } from './icons.js';
import { pushTaskDone } from './gcal.js';
import { ymd, weekOf, addDays, watchEvents, byDate, parseYmd } from './schedule.js';

export const TODO_MAX = 40;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ----- 순수 함수 (tests/unit.test.mjs) -----

/** 개인 할 일 입력 검사 */
export function cleanTodo(title) {
  const t = String(title ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return { ok: false, error: '할 일을 입력하세요.' };
  if ([...t].length > TODO_MAX) return { ok: false, error: `할 일은 ${TODO_MAX}자까지입니다.` };
  return { ok: true, value: t };
}

/**
 * 이번 주 목록 계산.
 * events: 날짜별 묶음(byDate), todos: [{id,title,done}], days: 일~토 7일, today: 'YYYY-MM-DD'
 * 휴업 일정은 할 일이 아니라 그날의 안내로만 보인다. 날짜가 지났는데 못 한 일정은 late.
 */
export function weekPlan({ events, todos, days, today, holiday = () => '' }) {
  const groups = days.map((date) => {
    const list = events[date] || [];
    const off = list.filter((e) => e.type === '휴업').map((e) => e.title);
    const items = list.filter((e) => e.type !== '휴업').map((e) => ({
      kind: 'event', id: e.id, title: e.title, time: e.time || '', type: e.type, done: !!e.done, late: !e.done && date < today,
    }));
    const note = [holiday(date), ...off].filter(Boolean).join(' · ');
    return { date, isToday: date === today, note, items };
  });
  const mine = todos.map((t) => ({ kind: 'todo', id: t.id, title: t.title, time: '', type: '', done: !!t.done, late: false, week: t.week || '' }));
  const all = [...mine, ...groups.flatMap((g) => g.items)];
  const done = all.filter((i) => i.done).length;
  const todayLeft = groups.find((g) => g.isToday)?.items.filter((i) => !i.done) || [];
  return { groups, mine, done, total: all.length, todayLeft, late: all.filter((i) => i.late).length };
}

// ----- 저장 -----
const todosCol = (ctx) => ctx.F.collection(ctx.db, 'weekTodos');

export async function setEventDone(ctx, id, done) {
  const ref = ctx.F.doc(ctx.db, 'events', id);
  await ctx.F.updateDoc(ref, { done: !!done });
  // 구글에서 가져온 할 일이면 완료 여부를 구글에도 보낸다(실패해도 앱 표시는 그대로, 다음 가져오기 때 다시 보냄)
  try { const ev = (await ctx.F.getDoc(ref)).data(); await pushTaskDone(ctx, id, ev, !!done); } catch { /* 앱 표시는 이미 저장됨 */ }
}

// ----- 화면 -----

/**
 * 홈 "할 일" 카드(이번 주 + 다음 주).
 * 넓은 화면(오른쪽 칸): 2주치를 한 카드에 합쳐서 보인다. 좁은 화면(폰·태블릿): 이번 주·다음 주를 각각 한 줄 요약(누르면 펼침)으로 나눠 달력 위에 둔다.
 * 돌려주는 { el, setNarrow(true|false), stop }
 */
export function weekTodoSection(ctx) {
  const today = ymd(new Date());
  const thisDays = weekOf(today);
  const nextDays = weekOf(addDays(thisDays[0], 7));
  const weeks = [{ label: '이번 주', start: thisDays[0], days: thisDays }, { label: '다음 주', start: nextDays[0], days: nextDays }];
  let events = {};
  let todos = [];
  let narrow = false;
  const offs = [];
  const wrap = h('div', { class: 'wk-wrap', id: 'week-todo' });

  /** 한 칸. idx: 보여 줄 주(0 이번 주, 1 다음 주), null이면 2주 합침 */
  function panel(idx) {
    const my = idx === null ? weeks : [weeks[idx]];
    const label = idx === null ? '이번 주·다음 주' : my[0].label;
    const sfx = idx === null ? '' : idx === 0 ? '' : '-next';   // 이번 주 칸은 예전 id를 그대로 쓴다
    let open = false;
    let picking = false;   // "고르기"를 누르면 내 할 일 줄에 체크칸이 나온다
    let mineIds = [];
    const pk = createPicker({
      ctx, noun: '할 일', ids: () => mineIds,
      message: (ids) => `할 일 ${ids.length}개를 지울까요? 되돌릴 수 없습니다.`,
      remove: async (ids) => { for (const id of ids) await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'weekTodos', id)); },
      reload: async () => { picking = false; draw(); },
    });
    const summary = h('button', { type: 'button', class: 'wk-sum', id: `wk-sum${sfx}`, 'aria-expanded': 'false', onclick: () => { open = !open; draw(); } });
    const head = h('div', { class: 'wk-head' });
    const body = h('div', { class: 'wk-body', id: `wk-body${sfx}` });
    const msg = h('p', { class: 'form-error', role: 'alert' });
    const input = h('input', { type: 'text', id: `wk-new${sfx}`, maxlength: TODO_MAX, placeholder: '개인 할 일 (예: 시험지 인쇄)', autocomplete: 'off', 'aria-label': `${idx === null ? '' : label + ' '}개인 할 일 추가` });
    const weekSel = idx === null ? h('select', { id: 'wk-new-week', 'aria-label': '어느 주 할 일인지' }, ...weeks.map((w) => h('option', { value: w.start }, w.label))) : null;
    const addForm = h('form', { class: 'wk-add', onsubmit: async (e) => {
      e.preventDefault();
      const r = cleanTodo(input.value);
      if (!r.ok) { msg.textContent = r.error; return; }
      msg.textContent = '';
      try {
        await ctx.F.addDoc(todosCol(ctx), { title: r.value, week: weekSel ? weekSel.value : my[0].start, done: false, createdAt: ctx.F.serverTimestamp() });
        track('이번 주 할 일 추가');
        input.value = '';
      } catch (err) { ctx.reportError(err, '할 일 저장'); }
    } }, weekSel, input, h('button', { type: 'submit', class: 'btn small' }, '추가'));
    const section = h('section', { class: 'card wk', id: idx === null ? undefined : `week-todo${sfx || '-this'}` }, summary, head, body);

    const row = (it) => {
      const pick = picking && it.kind === 'todo' ? pk.box(it.id, it.title) : null;
      const box = h('input', { type: 'checkbox', checked: it.done, 'aria-label': `${it.title} 완료`, onchange: async (e) => {
        const el = e.currentTarget;
        try {
          if (it.kind === 'event') await setEventDone(ctx, it.id, el.checked);
          else await ctx.F.updateDoc(ctx.F.doc(ctx.db, 'weekTodos', it.id), { done: el.checked });
          track(el.checked ? '할 일 완료' : '할 일 완료 취소');
        } catch (err) { el.checked = !el.checked; ctx.reportError(err, '완료 표시'); }
      } });
      if (picking) box.hidden = true;   // 골라서 지우는 동안엔 완료 체크칸을 숨겨 삭제 체크칸과 헷갈리지 않게
      return h('div', { class: `wk-row${it.done ? ' done' : ''}${it.late ? ' late' : ''}`, 'data-wk': it.id },
        pick,
        h('label', { class: 'wk-label' }, box,
          it.time ? h('span', { class: 'wk-time' }, it.time) : null,
          h('span', { class: 'wk-title' }, it.title)),
        it.late ? h('span', { class: 'wk-late' }, '안 함') : null,
        it.kind === 'todo' ? h('button', { type: 'button', class: 'btn small ghost wk-del', 'aria-label': `${it.title} 지우기`, onclick: async (e) => {
          const btn = e.currentTarget;
          if (!(await ask(`"${it.title}" 할 일을 지울까요?`, { ok: '지우기', danger: true }))) return;
          try { await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'weekTodos', it.id)); track('이번 주 할 일 지우기'); } catch (err) { ctx.reportError(err, '할 일 지우기'); }
          btn.blur?.();
        } }, iconEl('close', 16)) : null);
    };
    const dayBlock = (g) => h('div', { class: `wk-day${g.isToday ? ' today' : ''}` },
      h('div', { class: 'wk-d' }, `${WEEKDAYS[parseYmd(g.date).getDay()]} ${parseYmd(g.date).getDate()}${g.isToday ? ' · 오늘' : ''}${g.note ? ` · ${g.note}` : ''}`),
      ...(g.items.length ? g.items.map(row) : [h('div', { class: 'wk-none muted small' }, '일정 없음')]));

    function draw() {
      const days = my.flatMap((w) => w.days);
      const starts = my.map((w) => w.start);
      const p = weekPlan({ events, todos: todos.filter((t) => starts.includes(t.week)), days, today, holiday: holidayName });
      const left = p.todayLeft[0];
      const lead = idx === null ? '2주' : label;
      const sub = left ? `오늘 남은 일: ${left.time ? left.time + ' ' : ''}${left.title}${p.todayLeft.length > 1 ? ` 외 ${p.todayLeft.length - 1}` : ''}`
        : idx === 1 ? (p.total - p.done ? `남은 일 ${p.total - p.done}개` : '남은 일 없음') : '오늘 남은 일 없음';
      summary.hidden = !narrow;
      summary.setAttribute('aria-expanded', String(open));
      summary.replaceChildren(
        h('b', {}, `${lead} ${p.done} / ${p.total} 완료${p.late ? ` · 안 한 일 ${p.late}` : ''}`),
        h('span', { class: 'muted small' }, `${sub} · ${open ? '접기' : '펼치기'}`));
      head.hidden = narrow;
      head.replaceChildren(h('h2', {}, idx === null ? '이번 주·다음 주 할 일' : `${label} 할 일`), h('span', { class: 'wk-count' }, `${p.done} / ${p.total}`),
        h('span', { class: 'wk-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${p.total ? Math.round(p.done / p.total * 100) : 0}%` })));
      body.hidden = narrow && !open;
      mineIds = p.mine.map((i) => i.id);
      pk.resetBoxes();
      if (!p.mine.length) picking = false;
      const mineRows = (list) => list.map(row);
      const mineBlock = p.mine.length ? h('div', { class: 'wk-day' }, h('div', { class: 'wk-d' }, '내 할 일'),
        p.mine.length > 1 ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small ghost', id: `wk-pick${sfx}`, 'aria-pressed': String(picking),
          onclick: (e) => { picking = !picking; keepView(draw, e.currentTarget); } }, picking ? '고르기 끝' : '골라서 지우기')) : null,
        picking ? pk.bar : null,
        ...(idx === null
          ? weeks.flatMap((w) => { const l = p.mine.filter((i) => i.week === w.start); return l.length ? [h('div', { class: 'wk-wk' }, w.label), ...mineRows(l)] : []; })
          : mineRows(p.mine))) : null;
      const dayRows = idx === null
        ? weeks.flatMap((w) => [h('div', { class: 'wk-wk' }, w.label), ...p.groups.filter((g) => w.days.includes(g.date) && (g.items.length || g.note || g.isToday)).map(dayBlock)])
        : p.groups.filter((g) => g.items.length || g.note || g.isToday).map(dayBlock);
      body.replaceChildren(...[
        mineBlock, ...dayRows,
        p.total ? null : h('p', { class: 'muted small' }, `${idx === null ? '2주 동안' : label} 일정이 없습니다. 아래에 개인 할 일을 적을 수 있습니다.`),
        addForm, msg].filter(Boolean));
      pk.sync();
    }
    return { el: section, draw, resetOpen() { open = false; } };
  }

  const panels = { merged: panel(null), this: panel(0), next: panel(1) };
  const active = () => (narrow ? [panels.this, panels.next] : [panels.merged]);
  const drawAll = () => Object.values(panels).forEach((p) => p.draw());
  const mount = () => { wrap.replaceChildren(...active().map((p) => p.el)); };
  const redraw = () => keepView(drawAll);

  offs.push(watchEvents(ctx, weeks[0].days[0], weeks[1].days[6], (list) => { events = byDate(list); redraw(); }));
  const q = ctx.F.query(todosCol(ctx), ctx.F.where('week', 'in', weeks.map((w) => w.start)));
  offs.push(ctx.F.onSnapshot(q, (snap) => {
    todos = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
    redraw();
  }, (e) => ctx.reportError(e, '이번 주 할 일 불러오기')));
  mount();
  drawAll();
  return {
    el: wrap,
    setNarrow(v) { if (v !== narrow) { narrow = v; Object.values(panels).forEach((p) => p.resetOpen()); mount(); drawAll(); } },
    stop: () => offs.forEach((f) => f()),
  };
}
