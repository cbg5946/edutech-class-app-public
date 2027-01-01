// 일정: 월 달력(홈에는 compact 모드로 달력만, 일정 탭 #/schedule에는 전체)(공휴일 자동 표시). 날짜를 두 번 누르면(더블클릭·두 번 탭) 일정 추가.
// 데이터: events/{자동 ID} = { date:'YYYY-MM-DD', time, title, type, updatedAt } (교사 전용)
import { h } from './ui.js';
import { track } from './errors.js';
import { holidayName, hasLunar } from './holidays.js';
import { syncCalendars, isTask, pushTaskDone } from './gcal.js';
import { ask } from './ask.js';
import { createPicker } from './picklist.js';
import { iconEl } from './icons.js';

// '휴업'(재량휴업일·개교기념일 등)은 출결의 수업일수에서 자동으로 빠진다(13단계). 순서를 바꾸지 말고 뒤에만 더한다(색 번호).
export const EVENT_TYPES = ['수업', '회의', '행사', '평가', '상담', '출장', '연수', '기타', '휴업'];
export const TITLE_MAX = 40;
export const TIME_MAX = 20;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const DOUBLE_TAP_MS = 450;

// ----- 순수 함수 (tests/unit.test.mjs) -----

const pad = (n) => String(n).padStart(2, '0');
/** Date → 'YYYY-MM-DD' (이 기기 시간 기준) */
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** 'YYYY-MM-DD' → Date (그날 0시) */
export function parseYmd(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };

/** s가 들어 있는 주(일~토) 7일 */
export function weekOf(s) {
  const start = addDays(s, -parseYmd(s).getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** year년 month월(1~12) 달력 칸: 일요일부터 시작, 앞뒤 달 날짜 포함, 4~6주 */
export function monthGrid(year, month) {
  const first = ymd(new Date(year, month - 1, 1));
  const last = ymd(new Date(year, month, 0));
  const start = weekOf(first)[0];
  const end = weekOf(last)[6];
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 시간 글자에서 정렬용 분(分)을 찾는다. '14:00', '9시 30분', '오후 2시' → 분, 없으면 null */
export function timeKey(text) {
  const s = String(text ?? '');
  let m = s.match(/(\d{1,2})\s*[:시]\s*(\d{1,2})?/);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2] || 0);
  if (/오후|pm/i.test(s.slice(0, m.index + 1)) && hh < 12) hh += 12;
  return hh * 60 + mm;
}

/** 하루 안 순서: 시간 없는 것 → 시간 순 → 그 밖(예: 3교시)은 글자 순, 같으면 제목 순 */
export function sortEvents(list) {
  const rank = (e) => (!e.time ? -1 : timeKey(e.time) ?? 24 * 60);
  return [...list].sort((a, b) => rank(a) - rank(b)
    || String(a.time || '').localeCompare(String(b.time || ''), 'ko')
    || String(a.title).localeCompare(String(b.title), 'ko'));
}

/** 날짜별로 묶기 { 'YYYY-MM-DD': [정렬된 일정] } */
export function byDate(list) {
  const out = {};
  for (const e of list) (out[e.date] ||= []).push(e);
  for (const k of Object.keys(out)) out[k] = sortEvents(out[k]);
  return out;
}

/** 입력 검사. 맞으면 { ok: true, value }, 아니면 { ok: false, error } */
export function cleanEvent({ date, time, title, type, done, shared }) {
  const t = String(title ?? '').trim().replace(/\s+/g, ' ');
  const tm = String(time ?? '').trim().replace(/\s+/g, ' ');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || ymd(parseYmd(date)) !== date) return { ok: false, error: '날짜를 확인하세요.' };
  if (!t) return { ok: false, error: '일정 이름을 입력하세요.' };
  if ([...t].length > TITLE_MAX) return { ok: false, error: `일정 이름은 ${TITLE_MAX}자까지입니다.` };
  if ([...tm].length > TIME_MAX) return { ok: false, error: `시간은 ${TIME_MAX}자까지입니다.` };
  if (!EVENT_TYPES.includes(type)) return { ok: false, error: '업무를 고르세요.' };
  const value = { date, time: tm, title: t, type };
  if (done) value.done = true;
  if (shared) value.shared = true;   // 학생·학부모에게 보이는 일정(sharedEvents에 사본이 생긴다). 기본은 비공개
  return { ok: true, value };
}

// ----- 저장 -----

function eventsCol(ctx) { return ctx.F.collection(ctx.db, 'events'); }

/** [from, to] 날짜 범위 일정을 실시간으로 받는다. 돌려주는 함수로 해제. */
export function watchEvents(ctx, from, to, cb) {
  const q = ctx.F.query(eventsCol(ctx), ctx.F.where('date', '>=', from), ctx.F.where('date', '<=', to), ctx.F.orderBy('date'));
  return ctx.F.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (e) => ctx.reportError(e, '일정 불러오기'));
}

/**
 * 학생·학부모에게 보일 일정의 사본(sharedEvents/{일정 id}). 날짜·시간·이름·업무만 담는다(완료 표시·개인 할 일은 events에만 있어 새지 않는다).
 * events에서 shared가 켜진 일정만 사본을 두고, 꺼졌거나 지워졌으면 사본을 지운다. 일정을 고치는 모든 곳(일정 탭·구글·교육과정 가져오기)이 부른다.
 */
export async function syncShared(ctx, id) {
  const { F, db } = ctx;
  const ref = F.doc(db, 'sharedEvents', id);
  const s = await F.getDoc(F.doc(db, 'events', id));
  const d = s.exists() ? s.data() : null;
  if (d?.shared === true) await F.setDoc(ref, { date: d.date, time: d.time || '', title: d.title, type: d.type, updatedAt: F.serverTimestamp() });
  else await F.deleteDoc(ref);
}

async function saveEvent(ctx, id, value) {
  const data = { ...value, updatedAt: ctx.F.serverTimestamp() };
  if (id) await ctx.F.setDoc(ctx.F.doc(ctx.db, 'events', id), data);
  else id = (await ctx.F.addDoc(eventsCol(ctx), data)).id;
  await syncShared(ctx, id);
}

/** 학생·학부모용: [from, to] 날짜의 공개 일정을 한 번 읽는다(sharedEvents) */
export async function loadSharedEvents(ctx, from, to) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'sharedEvents'), F.where('date', '>=', from), F.where('date', '<=', to), F.orderBy('date')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ----- 화면 -----

const typeClass = (type) => `ev-t${Math.max(0, EVENT_TYPES.indexOf(type))}`;
/** 완료한 일정은 흐리게(ev-done), 이번 주에 날짜가 지났는데 못 한 일정은 살구색(ev-late). 휴업은 할 일이 아니라 제외 */
const stateClass = (e) => {
  if (e.type === '휴업') return '';
  if (e.done) return ' ev-done';
  const now = ymd(new Date());
  return e.date < now && e.date >= weekOf(now)[0] ? ' ev-late' : '';
};
const label = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`; };

/** 메인 화면에 붙이는 일정 카드. 돌려주는 함수로 정리. */
export function scheduleSection(ctx, { compact = false } = {}) {
  const today = ymd(new Date());
  let selected = today;
  let view = { y: parseYmd(today).getFullYear(), m: parseYmd(today).getMonth() + 1 };
  let events = {};
  let off = null;
  let lastTap = { date: '', at: 0 };

  const monthTitle = h('h3', { class: 'cal-month', 'aria-live': 'polite' });
  const lunarNote = h('p', { class: 'muted small', hidden: true }, '이 해의 설날·부처님오신날·추석은 아직 달력에 표시되지 않습니다.');
  const grid = h('div', { class: 'cal-grid', id: 'calendar', role: 'grid' });
  const dialog = h('dialog', { class: 'ev-dialog', id: 'event-dialog' });

  // 이달 일정 목록(달력은 칸이라 체크하기 어렵다): 고른 일정을 한 번에 지운다. 홈 달력(compact)에는 없다
  const ymKey = () => `${view.y}-${String(view.m).padStart(2, '0')}`;
  const monthEvents = () => Object.keys(events).filter((d) => d.startsWith(ymKey())).sort().flatMap((d) => events[d]);
  const listBox = h('div', { class: 'ws-list', id: 'cal-list' });
  const pk = compact ? null : createPicker({
    ctx, noun: '일정', ids: () => monthEvents().map((e) => e.id),
    message: (ids) => `이달 일정 ${ids.length}개를 지울까요? 구글 캘린더에서 가져온 일정은 다음에 가져올 때 다시 생길 수 있습니다.`,
    remove: async (ids) => { for (const id of ids) { await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'events', id)); await syncShared(ctx, id); } },
    reload: async () => {},
  });
  const manage = compact ? null : h('details', { class: 'cal-manage', id: 'cal-manage' },
    h('summary', {}, '이달 일정 목록 · 골라서 지우기'), pk.bar, listBox);
  function drawList() {
    if (compact) return;
    pk.resetBoxes();
    const list = monthEvents();
    listBox.replaceChildren(...(list.length ? list.map((e) => h('div', { class: 'ws-row', 'data-evrow': e.id },
      pk.box(e.id, `${e.date} ${e.title}`),
      h('span', { class: 'ws-title' }, e.title),
      h('span', { class: 'muted small' }, `${e.date.slice(5).replace('-', '/')}${e.time ? ` ${e.time}` : ''} · ${e.type}`)))
      : [h('p', { class: 'muted small' }, '이 달에는 일정이 없습니다.')]));
    pk.sync();
  }

  const section = h('section', { class: `card schedule${compact ? ' compact' : ''}` },
    compact ? null : h('div', { class: 'section-head' },
      h('h2', {}, '일정'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', id: 'cur-import', onclick: () => import('./curriculumui.js').then((m) => m.openCurriculumImport(ctx)).catch((e) => ctx.reportError(e, '교육과정 가져오기')) }, '교육과정 파일에서 가져오기'),
        h('button', { type: 'button', class: 'btn', id: 'gcal-sync', onclick: (e) => syncGoogle(e.currentTarget) }, '구글 캘린더·할 일 가져오기'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => openForm({ date: selected }) }, '＋ 일정 추가'))),
    h('div', { class: 'cal-head' },
      h('button', { type: 'button', class: 'btn small', 'aria-label': '이전 달', onclick: () => shiftMonth(-1) }, iconEl('prev', 18)),
      monthTitle,
      h('button', { type: 'button', class: 'btn small', 'aria-label': '다음 달', onclick: () => shiftMonth(1) }, iconEl('next', 18)),
      h('button', { type: 'button', class: 'btn small accent', onclick: () => goToday() }, '오늘'),
      compact ? h('a', { class: 'btn small ghost cal-open', href: '#/schedule', 'aria-label': '일정 탭 열기' }, '일정') : null),
    h('div', { class: 'cal-weekdays', 'aria-hidden': 'true' }, ...WEEKDAYS.map((w, i) => h('div', { class: i === 0 ? 'sun' : i === 6 ? 'sat' : '' }, w))),
    grid,
    lunarNote,
    compact ? null : h('p', { class: 'muted small cal-hint' }, '날짜를 두 번 누르면 일정을 추가합니다. 일정을 누르면 고치거나 지울 수 있습니다.'),
    manage,
    dialog);

  const chip = (e) => h('button', {
    type: 'button', class: `ev ${typeClass(e.type)}${e.gcalId ? ' ev-gcal' : ''}${e.shared ? ' ev-shared' : ''}${stateClass(e)}`, 'data-ev': e.id, title: `[${e.type}] ${e.time ? e.time + ' ' : ''}${e.title}${e.shared ? ' (학생·학부모에게 보임)' : ''}`,
    onclick: (ev) => { ev.stopPropagation(); openForm(e); },
  }, e.done ? h('span', { class: 'ev-check', 'aria-label': '완료' }, '✓') : null, e.time ? h('span', { class: 'ev-time' }, e.time) : null, h('span', { class: 'ev-title' }, e.title), e.shared ? h('span', { class: 'ev-pub' }, '공개') : null);

  function drawMonth() {
    monthTitle.textContent = `${view.y}년 ${view.m}월`;
    lunarNote.hidden = hasLunar(view.y);
    const days = monthGrid(view.y, view.m);
    grid.replaceChildren(...days.map((d) => {
      const date = parseYmd(d);
      const holiday = holidayName(d);
      // 홈 달력(compact)은 공휴일 이름과 같은 제목의 일정은 한 번만 보이게 뺀다
      const same = (t) => { const s = String(t).trim(); return s === holiday || s === holiday?.replace(/\(.*\)/, '').trim(); };
      const list = (events[d] || []).filter((e) => !(compact && holiday && same(e.title)));
      const out = date.getMonth() + 1 !== view.m;
      const cls = ['cal-day', out && 'out', d === today && 'today', d === selected && 'selected',
        date.getDay() === 0 && 'sun', date.getDay() === 6 && 'sat', holiday && 'holiday'].filter(Boolean).join(' ');
      return h('div', { class: cls, 'data-date': d, role: 'gridcell', 'aria-label': `${label(d)}${holiday ? ` ${holiday}` : ''}, 일정 ${list.length}개`, 'aria-selected': String(d === selected) },
        h('div', { class: 'cal-top' }, h('span', { class: 'cal-num' }, date.getDate()),
          holiday ? h('span', { class: 'cal-holiday', title: holiday }, holiday.replace(/\(.*\)/, '')) : null),
        ...(compact
          ? [...list.slice(0, 2).map((e) => h('span', { class: `ev ev-mini ${typeClass(e.type)}${stateClass(e)}`, title: e.title }, h('span', { class: 'ev-title' }, `${e.done ? '✓ ' : ''}${e.title}`))),
            list.length > 2 ? h('span', { class: 'cal-more' }, `+${list.length - 2}`) : null]
          : [...list.slice(0, 3).map((e) => chip(e)),
            list.length > 3 ? h('span', { class: 'cal-more' }, `+${list.length - 3}`) : null]));
    }));
  }

  function draw() { drawMonth(); drawList(); }

  function subscribe() {
    off?.();
    const days = monthGrid(view.y, view.m);
    off = watchEvents(ctx, days[0], days[days.length - 1], (list) => { events = byDate(list); draw(); });
  }

  function shiftMonth(n) {
    const d = new Date(view.y, view.m - 1 + n, 1);
    view = { y: d.getFullYear(), m: d.getMonth() + 1 };
    selected = view.y === parseYmd(today).getFullYear() && view.m === parseYmd(today).getMonth() + 1 ? today : ymd(d);
    events = {};
    draw();
    subscribe();
  }
  function goToday() {
    const t = parseYmd(today);
    view = { y: t.getFullYear(), m: t.getMonth() + 1 };
    selected = today;
    draw();
    subscribe();
  }

  // 한 번 누르면 날짜 선택, 같은 날짜를 짧은 시간 안에 두 번 누르면 일정 추가.
  // 전자칠판·태블릿은 dblclick이 잘 안 오므로 마우스·터치·펜 모두 pointerup으로 직접 센다.
  function onDayTap(e) {
    if (e.button > 0) return;
    if (compact) { if (e.target.closest('[data-date]')) location.hash = '#/schedule'; return; }
    if (e.target.closest('.ev')) return;
    const cell = e.target.closest('[data-date]');
    if (!cell) return;
    const d = cell.dataset.date;
    const now = Date.now();
    if (lastTap.date === d && now - lastTap.at < DOUBLE_TAP_MS) {
      lastTap = { date: '', at: 0 };
      openForm({ date: d });
      return;
    }
    lastTap = { date: d, at: now };
    if (d !== selected) { selected = d; draw(); }
  }
  grid.addEventListener('pointerup', onDayTap);
  // 마우스 더블클릭 때 글자가 선택되지 않게
  grid.addEventListener('mousedown', (e) => { if (e.detail > 1) e.preventDefault(); });

  async function syncGoogle(btn) {
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '가져오는 중…';
    try {
      const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'));
      const r = await syncCalendars(ctx, s.data()?.gcalCalendars || []);
      track(`구글 캘린더 가져오기 ${r.total}개`);
      ctx.toast(`구글 캘린더·할 일: 새로 ${r.added} · 바뀜 ${r.updated} · 지움 ${r.deleted} (받은 ${r.total}개 중 할 일 ${r.tasks}개, 지난 30일~앞으로 180일)`, { ms: 6000 });
      if (r.tasksError) ctx.reportError(new Error(r.tasksError), '구글 할 일 가져오기');
    } catch (e) { ctx.reportError(e, '구글 캘린더 가져오기'); } finally { btn.disabled = false; btn.textContent = old; }
  }

  function openForm(ev) {
    const editing = !!ev.id;
    const date = h('input', { type: 'date', name: 'date', value: ev.date, required: true });
    const type = h('select', { name: 'type' }, ...EVENT_TYPES.map((t) => h('option', { value: t, selected: t === (ev.type || '수업') }, t)));
    const title = h('input', { type: 'text', name: 'title', value: ev.title || '', maxlength: TITLE_MAX, placeholder: '예: 학년 협의회', autocomplete: 'off' });
    const time = h('input', { type: 'text', name: 'time', value: ev.time || '', maxlength: TIME_MAX, placeholder: '예: 14:00, 3교시 (비워도 됨)', autocomplete: 'off' });
    const done = h('input', { type: 'checkbox', name: 'done', checked: !!ev.done });
    const shared = h('input', { type: 'checkbox', name: 'shared', checked: !!ev.shared });
    const msg = h('p', { class: 'form-error', role: 'alert' });
    const close = () => dialog.close();

    const form = h('form', { method: 'dialog', onsubmit: async (e) => {
      e.preventDefault();
      const r = cleanEvent({ date: date.value, time: time.value, title: title.value, type: type.value, done: done.checked, shared: shared.checked });
      if (!r.ok) { msg.textContent = r.error; return; }
      try {
        await saveEvent(ctx, ev.id, ev.gcalId ? { ...r.value, gcalId: ev.gcalId, gcalCal: ev.gcalCal, ...(ev.gcalList ? { gcalList: ev.gcalList } : {}), ...(ev.gcalDonePending ? { gcalDonePending: true } : {}) } : r.value);
        if (isTask(ev) && !!ev.done !== !!r.value.done) await pushTaskDone(ctx, ev.id, ev, !!r.value.done).catch(() => {});
        track(editing ? '일정 고치기' : '일정 추가');
        ctx.toast(editing ? '일정을 고쳤습니다.' : '일정을 추가했습니다.');
        close();
      } catch (err) { ctx.reportError(err, '일정 저장'); }
    } },
    h('h2', {}, editing ? '일정 고치기' : '일정 추가'),
    ev.gcalId ? h('p', { class: 'muted small', id: 'gcal-note' }, '구글 캘린더·할 일에서 가져온 일정입니다. 여기서 고치거나 지워도 다음에 가져올 때 구글 내용으로 돌아갑니다. 구글에서 고치세요.') : null,
    h('label', { class: 'block' }, '날짜', date),
    h('label', { class: 'block' }, '업무', type),
    h('label', { class: 'block' }, '일정 이름', title),
    h('label', { class: 'block' }, '시간', time),
    h('label', { class: 'block row' }, done, '완료했어요'),
    h('label', { class: 'block row' }, shared, '학생·학부모에게 보이기'),
    h('p', { class: 'muted small' }, '켜면 날짜·시간·이름·업무만 학생·학부모 화면에 보입니다. 완료 표시는 보이지 않습니다. 끄면 선생님만 봅니다.'),
    msg,
    h('div', { class: 'row ev-actions' },
      editing ? h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        if (!(await ask(`"${ev.title}" 일정을 지울까요?`, { ok: '지우기', danger: true }))) return;
        try {
          await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'events', ev.id));
          await syncShared(ctx, ev.id);
          track('일정 지우기');
          ctx.toast('일정을 지웠습니다.');
          close();
        } catch (err) { ctx.reportError(err, '일정 지우기'); }
      } }, '지우기') : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn ghost', onclick: close }, '취소'),
      h('button', { type: 'submit', class: 'btn primary' }, '저장')));

    dialog.replaceChildren(form);
    dialog.showModal();
    title.focus();
  }

  draw();
  subscribe();
  return { el: section, stop: () => { off?.(); if (dialog.open) dialog.close(); } };
}
