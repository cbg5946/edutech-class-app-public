// 구글 캘린더 → 앱 일정(events) 한 방향 동기화. 교사가 "구글 캘린더 가져오기"를 누를 때만 한다.
// 구글 '할 일'(Tasks)도 같이 가져온다(마감일이 있는 것만, 일정처럼 events에 넣어 달력·홈 이번 주 할 일에 보인다). 권한: calendar.readonly(읽기만) + tasks(할 일 읽기, 앱에서 체크한 완료 여부만 구글로 보냄). 토큰은 Google Identity Services로 받아 이 창 메모리에만 둔다(약 1시간).
// 가져온 일정은 events 문서에 gcalId·gcalCal이 붙는다. 다시 가져오면 구글 내용으로 덮어쓰고, 구글에서 지운 것은 앱에서도 지운다.
// 앱에서 직접 만든 일정(gcalId 없음)은 건드리지 않는다.
import { h } from './ui.js';
import { loadGis } from './drive.js';
import { ymd, addDays, TITLE_MAX, syncShared } from './schedule.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/tasks';
const API = 'https://www.googleapis.com/calendar/v3';
const TASKS_API = 'https://tasks.googleapis.com/tasks/v1';
export const PAST_DAYS = 30;
export const FUTURE_DAYS = 180;
export const TZ = 'Asia/Seoul';

// ----- 순수 함수 (tests/unit.test.mjs) -----

/** 캘린더 ID → 짧은 키(FNV-1a 8자리). 문서 ID에 쓴다. */
export function calKey(calId) {
  let x = 0x811c9dc5;
  for (const ch of String(calId)) { x ^= ch.codePointAt(0); x = Math.imul(x, 0x01000193) >>> 0; }
  return x.toString(16).padStart(8, '0');
}
export const docIdOf = (calId, evId) => `gc_${calKey(calId)}_${String(evId).replace(/[^\w-]/g, '_')}`.slice(0, 700);

/** 구글 일정 하나 → { id, value } (가져올 수 없으면 null). 하루 종일 일정이 여러 날이면 시작일에 "(~M/D)"를 붙인다. */
export function mapEvent(ev, calId) {
  if (!ev || ev.status === 'cancelled' || !ev.id) return null;
  const s = ev.start || {};
  const e = ev.end || {};
  let date; let time = ''; let suffix = '';
  if (s.date) {
    date = s.date;
    const last = e.date ? addDays(e.date, -1) : date;   // 구글의 end.date는 끝난 다음 날
    if (last > date) { const [, m, d] = last.split('-').map(Number); suffix = ` (~${m}/${d})`; }
  } else if (s.dateTime) {
    date = s.dateTime.slice(0, 10);
    time = s.dateTime.slice(11, 16);
  } else return null;
  const base = String(ev.summary || '(제목 없음)').trim() || '(제목 없음)';
  const title = (base.slice(0, TITLE_MAX - suffix.length) + suffix).slice(0, TITLE_MAX);
  return { id: docIdOf(calId, ev.id), value: { date, time, title, type: '기타', gcalId: String(ev.id).slice(0, 1000), gcalCal: calKey(calId) } };
}

/** 구글 할 일 하나 → { id, value } (마감일이 없거나 지워진 것은 null). 마감일은 날짜만 의미가 있다(시간은 구글이 항상 00:00Z로 준다). 끝낸 할 일은 done 표시. */
export function mapTask(t, listId) {
  if (!t || t.deleted || !t.id || !/^\d{4}-\d{2}-\d{2}/.test(t.due || '')) return null;
  const date = t.due.slice(0, 10);
  const title = (String(t.title || '').trim() || '(제목 없음)').slice(0, TITLE_MAX);
  const key = `tasks:${listId}`;
  const value = { date, time: '', title, type: '기타', gcalId: `t_${String(t.id).slice(0, 990)}`, gcalCal: calKey(key), gcalList: String(listId).slice(0, 300), done: t.status === 'completed' };
  return { id: docIdOf(key, t.id), value };
}

/** 지금 앱에 있는 가져온 일정(existing: [{id, gcalCal, ...}]) vs 새로 받은 것(incoming: [{id,value}]) → 쓸 것·지울 것 */
export function planSync(existing, incoming, calKeys) {
  const keys = new Set(calKeys);
  const inIds = new Set(incoming.map((x) => x.id));
  const same = (a, b) => a && ['date', 'time', 'title', 'type', 'gcalId', 'gcalCal'].every((k) => (a[k] ?? '') === (b[k] ?? '')) && (b.done === undefined || !!a.done === b.done);   // 구글 할 일은 완료 여부도 구글 기준으로 맞춘다(캘린더 일정은 done이 없어 건드리지 않음)
  const byId = new Map(existing.map((x) => [x.id, x]));
  return {
    upserts: incoming.filter((x) => !same(byId.get(x.id), x.value)),
    deletes: existing.filter((x) => x.gcalCal && keys.has(x.gcalCal) && !inIds.has(x.id)).map((x) => x.id),
  };
}

export function syncRange(now = new Date()) {
  const today = ymd(now);
  return { from: addDays(today, -PAST_DAYS), to: addDays(today, FUTURE_DAYS) };
}

// ----- Google 호출 -----
let token = null;

export async function getCalendarToken(ctx) {
  if (token && Date.now() < token.until) return token.value;
  const clientId = ctx.cfg?.googleClientId;
  if (!clientId) throw Object.assign(new Error('Google 연결 설정이 없습니다. Netlify 환경변수 GOOGLE_OAUTH_CLIENT_ID를 넣고 다시 배포하세요(INSTALL.md 9절).'), { code: 'gcal/no-client' });
  await loadGis();
  return new Promise((ok, fail) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE, login_hint: ctx.user?.email || undefined,
      callback: (r) => {
        if (r.error) return fail(Object.assign(new Error(`구글 캘린더 권한을 받지 못했습니다 (${r.error}).`), { code: `gcal/${r.error}` }));
        token = { value: r.access_token, until: Date.now() + (Number(r.expires_in) - 60) * 1000 };
        ok(token.value);
      },
      error_callback: (e) => fail(Object.assign(new Error(e?.type === 'popup_closed' ? 'Google 권한 창이 닫혔습니다. 다시 눌러 주세요.' : 'Google 권한 창을 열지 못했습니다. 팝업 차단을 풀어 주세요.'), { code: `gcal/${e?.type || 'popup'}` })),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function call(ctx, path, params = {}, base = API, opts = {}) {
  const t = await getCalendarToken(ctx);
  const url = `${base}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { method: opts.method || 'GET', headers: { authorization: `Bearer ${t}`, ...(opts.body ? { 'content-type': 'application/json' } : {}) }, ...(opts.body ? { body: JSON.stringify(opts.body) } : {}) });
  if (res.status === 401) token = null;
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch { /* 빈 응답 */ }
    if (res.status === 403 && /has not been used|is disabled/i.test(msg) && base === TASKS_API) {
      throw Object.assign(new Error('Google Cloud에서 "Google Tasks API"가 꺼져 있습니다. INSTALL.md 11절대로 켠 뒤 다시 누르세요.'), { code: 'gcal/tasks-api-disabled', status: 403 });
    }
    if (res.status === 403 && /has not been used|is disabled/i.test(msg)) {
      throw Object.assign(new Error('Google Cloud에서 "Google Calendar API"가 꺼져 있습니다. INSTALL.md 11절대로 켠 뒤 다시 누르세요.'), { code: 'gcal/api-disabled', status: 403 });
    }
    throw Object.assign(new Error(`구글 캘린더 오류 (HTTP ${res.status}) ${msg}`.trim()), { code: `gcal/http-${res.status}`, status: res.status });
  }
  return res.json();
}

/** 내 캘린더 목록 [{ id, name, primary }] */
export async function listCalendars(ctx) {
  const out = [];
  let pageToken;
  do {
    const r = await call(ctx, '/users/me/calendarList', { minAccessRole: 'reader', ...(pageToken ? { pageToken } : {}) });
    for (const c of r.items || []) out.push({ id: c.id, name: String(c.summaryOverride || c.summary || c.id).slice(0, 60), primary: !!c.primary });
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

export const isTask = (ev) => String(ev?.gcalId || '').startsWith('t_');

/** 앱의 완료 표시를 구글 할 일에 보낸다(완료 여부만. 제목·날짜는 안 보냄) */
async function patchTaskDone(ctx, ev, done) {
  await call(ctx, `/lists/${encodeURIComponent(ev.gcalList)}/tasks/${encodeURIComponent(String(ev.gcalId).slice(2))}`, {}, TASKS_API,
    { method: 'PATCH', body: done ? { status: 'completed' } : { status: 'needsAction', completed: null } });
}

/**
 * 앱에서 가져온 할 일의 완료를 바꾼 뒤 부른다. 먼저 "아직 구글에 못 보냄" 표시(gcalDonePending)를 남기고,
 * 이 창에 구글 허용 토큰이 있으면 바로 보낸다(팝업을 띄우지 않음). 없으면 다음 "가져오기" 때 보낸다.
 */
export async function pushTaskDone(ctx, id, ev, done) {
  if (!isTask(ev) || !ev.gcalList) return false;
  const ref = ctx.F.doc(ctx.db, 'events', id);
  if (!(token && Date.now() < token.until)) { await ctx.F.updateDoc(ref, { gcalDonePending: true }); return false; }
  try {
    await patchTaskDone(ctx, ev, done);
    await ctx.F.updateDoc(ref, { gcalDonePending: false });
    return true;
  } catch { await ctx.F.updateDoc(ref, { gcalDonePending: true }); return false; }
}

/** 구글로 못 보낸 완료 표시를 보낸다 (가져오기 때, 구글 내용을 읽기 전에) */
async function flushPending(ctx) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'events'), F.where('gcalDonePending', '==', true)));
  for (const d of snap.docs) {
    const ev = d.data();
    if (!isTask(ev) || !ev.gcalList) { await F.updateDoc(d.ref, { gcalDonePending: false }); continue; }
    await patchTaskDone(ctx, ev, !!ev.done);
    await F.updateDoc(d.ref, { gcalDonePending: false });
  }
}

/** 구글 할 일 목록들 [{ id, name }] */
async function listTaskLists(ctx) {
  const out = [];
  let pageToken;
  do {
    const r = await call(ctx, '/users/@me/lists', { maxResults: '100', ...(pageToken ? { pageToken } : {}) }, TASKS_API);
    for (const l of r.items || []) out.push({ id: l.id, name: l.title || l.id });
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

async function listTasks(ctx, listId, from, to) {
  const out = [];
  let pageToken;
  do {
    const r = await call(ctx, `/lists/${encodeURIComponent(listId)}/tasks`, {
      showCompleted: 'true', showHidden: 'true', maxResults: '100',
      dueMin: `${from}T00:00:00.000Z`, dueMax: `${to}T23:59:59.000Z`, ...(pageToken ? { pageToken } : {}),
    }, TASKS_API);
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

async function listEvents(ctx, calId, from, to) {
  const out = [];
  let pageToken;
  do {
    const r = await call(ctx, `/calendars/${encodeURIComponent(calId)}/events`, {
      singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', timeZone: TZ,
      timeMin: `${from}T00:00:00+09:00`, timeMax: `${addDays(to, 1)}T00:00:00+09:00`, ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

/** 고른 캘린더(없으면 기본 캘린더 'primary')에서 가져와 events에 반영. { added, updated, deleted, total } */
export async function syncCalendars(ctx, calendars) {
  const { F, db } = ctx;
  const cals = calendars?.length ? calendars : [{ id: 'primary', name: '기본 캘린더' }];
  const { from, to } = syncRange();
  const incoming = [];
  for (const c of cals) {
    for (const ev of await listEvents(ctx, c.id, from, to)) {
      const m = mapEvent(ev, c.id);
      if (m && m.value.date >= from && m.value.date <= to) incoming.push(m);
    }
  }
  // 구글 할 일: 실패해도 캘린더 일정은 반영한다(실패하면 할 일은 지우지도 않는다)
  const keys = cals.map((c) => calKey(c.id));
  let tasksError = '';
  let tasksTotal = 0;
  try {
    await flushPending(ctx);
    for (const l of await listTaskLists(ctx)) {
      const tk = [];
      for (const t of await listTasks(ctx, l.id, from, to)) {
        const m = mapTask(t, l.id);
        if (m && m.value.date >= from && m.value.date <= to) tk.push(m);
      }
      incoming.push(...tk);
      tasksTotal += tk.length;
      keys.push(calKey(`tasks:${l.id}`));
    }
  } catch (e) { tasksError = e.message || '구글 할 일을 가져오지 못했습니다.'; }
  const snap = await F.getDocs(F.query(F.collection(db, 'events'), F.where('date', '>=', from), F.where('date', '<=', to)));
  const existing = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.gcalId);
  const plan = planSync(existing, incoming, keys);
  const ops = [...plan.upserts.map((x) => ['set', x]), ...plan.deletes.map((id) => ['del', id])];
  for (let i = 0; i < ops.length; i += 400) {
    const b = F.writeBatch(db);
    for (const [kind, x] of ops.slice(i, i + 400)) {
      if (kind === 'set') b.set(F.doc(db, 'events', x.id), { ...x.value, updatedAt: F.serverTimestamp() }, { merge: true });   // merge: 교사가 누른 완료(done) 표시를 지우지 않는다
      else b.delete(F.doc(db, 'events', x));
    }
    await b.commit();
  }
  // 공개한 일정이 구글에서 바뀌거나 지워졌으면 학생·학부모용 사본도 맞춘다
  const sharedIds = new Set(existing.filter((x) => x.shared).map((x) => x.id));
  for (const id of [...plan.upserts.map((x) => x.id), ...plan.deletes].filter((id) => sharedIds.has(id))) await syncShared(ctx, id);
  const had = new Set(existing.map((x) => x.id));
  return { added: plan.upserts.filter((x) => !had.has(x.id)).length, updated: plan.upserts.filter((x) => had.has(x.id)).length, deleted: plan.deletes.length, total: incoming.length, tasks: tasksTotal, tasksError };
}

/** 설정 화면 카드: 가져올 캘린더 고르기 (settings/app.gcalCalendars, 비우면 기본 캘린더) */
export function gcalSettingsCard(ctx, saved = []) {
  let chosen = new Map(saved.map((c) => [c.id, c]));
  const listBox = h('div', { class: 'te-students', id: 'gcal-list' });
  const status = h('p', { class: 'muted small', id: 'gcal-status' });
  const showStatus = () => { status.textContent = chosen.size ? `가져올 캘린더: ${[...chosen.values()].map((c) => c.name).join(', ')}` : '고른 캘린더가 없어 기본 캘린더(내 이름의 캘린더)를 가져옵니다.'; };
  showStatus();
  const load = h('button', { type: 'button', class: 'btn', id: 'gcal-load', onclick: async () => {
    load.disabled = true;
    try {
      const cals = await listCalendars(ctx);
      listBox.replaceChildren(...cals.map((c) => h('label', { class: 'small te-student' },
        h('input', { type: 'checkbox', checked: chosen.has(c.id), 'aria-label': `${c.name} 가져오기`, onchange: (e) => { if (e.currentTarget.checked) chosen.set(c.id, { id: c.id, name: c.name }); else chosen.delete(c.id); } }),
        ` ${c.name}${c.primary ? ' (기본)' : ''}`)));
      save.hidden = false;
    } catch (e) { ctx.reportError(e, '캘린더 목록'); } finally { load.disabled = false; }
  } }, '캘린더 목록 불러오기');
  const save = h('button', { type: 'button', class: 'btn primary', hidden: true, id: 'gcal-save', onclick: async () => {
    try {
      await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { gcalCalendars: [...chosen.values()].slice(0, 20) }, { merge: true });
      showStatus();
      ctx.toast('가져올 캘린더를 저장했습니다.');
    } catch (e) { ctx.reportError(e, '캘린더 저장'); }
  } }, '저장');
  return h('section', { class: 'card', id: 'gcal-settings' }, h('h2', {}, '구글 캘린더 가져오기'),
    h('p', { class: 'muted small' }, `메인 달력의 "구글 캘린더 가져오기"를 누르면 지난 ${PAST_DAYS}일~앞으로 ${FUTURE_DAYS}일 일정을 가져옵니다(읽기만, 구글 캘린더는 바뀌지 않음). 구글에서 지운 일정은 앱에서도 지우고, 앱에서 직접 만든 일정은 그대로 둡니다.`),
    status, h('div', { class: 'row wrap' }, load, save), listBox);
}
