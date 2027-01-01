// 학부모 앱의 "새 소식(N)" 계산·기억. 아이콘(메인)과 사이드바가 같은 값을 쓴다.
// 본 기록은 보호자 계정별로 서버(parentSeen/{sid} 또는 {sid}_2)에 저장해 기기가 달라도 같다. 공지는 기존 읽음 기록(noticeReads)을 그대로 쓴다.
import { getDay } from '../features/diary/data.js';
import { recentDates, todayStr } from '../features/diary/model.js';
import { loadParentResults } from './parent.js';
import { loadParentNotices } from './noticeparent.js';
import { parentState } from './noticemodel.js';
import { PARENT_APPS, countNew, latestStamp } from './parentnewsmodel.js';
export { PARENT_APPS, countNew, latestStamp };

const ms = (t) => t?.toMillis?.() || (typeof t === 'number' ? t : 0);

const seenRef = (ctx) => ctx.F.doc(ctx.db, 'parentSeen', ctx.g === 2 ? `${ctx.sid}_2` : ctx.sid);

const state = { ctx: null, stamps: {}, seen: {}, notices: 0, termPub: null, loaded: false };
const listeners = new Set();
const emit = () => listeners.forEach((f) => { try { f(counts()); } catch (e) { console.error(e); } });

/** 항목별 N 개수 */
export function counts() {
  const c = { notices: state.notices, term: state.termPub && ms(state.termPub.pubAt) > Number(state.seen.term || 0) ? 1 : 0 };
  for (const k of ['diary', 'reports', 'ws']) c[k] = countNew(state.stamps[k] || [], state.seen[k]);
  return c;
}
/** 지금 알고 있는 새 소식 자료를 글자로. 다시 읽은 뒤 달라졌는지 견준다(refresh.js) */
export const snapshot = () => JSON.stringify([state.stamps, state.notices, ms(state.termPub?.pubAt)]);
export function onNews(cb) { listeners.add(cb); if (state.loaded) cb(counts()); return () => listeners.delete(cb); }

// 막힌 자료(permission-denied)는 없는 것(null), 못 읽은 것(인터넷 끊김 등)은 undefined → 앞서 읽은 값을 지킨다
const quiet = (p) => p.catch((e) => { if (e?.code === 'permission-denied') return null; console.error(e); return undefined; });

async function loadStamps(ctx) {
  const [days, res, reps] = await Promise.all([
    quiet(Promise.all(recentDates(todayStr(), 7).map((d) => getDay(ctx, d)))),
    quiet(loadParentResults(ctx)),
    quiet(import('../features/assessment/data.js').then((d) => d.listMyParentReports(ctx))),
  ]);
  if (days !== undefined) state.stamps.diary = (days || []).filter((d) => d && d.published).map((d) => ms(d.updatedAt) || Date.parse(d.date) || 1);
  if (res !== undefined) state.stamps.ws = (res || []).map((w) => ms(w.result.updatedAt) || ms(w.updatedAt) || 1);
  if (reps !== undefined) state.stamps.reports = (reps || []).map((r) => ms(r.pubAt) || 1);
}
async function loadNotices(ctx) {
  const list = await quiet(loadParentNotices(ctx));
  if (list !== undefined) state.notices = (list || []).filter((n) => { const s = parentState(n, n.read, n.reply); return s === '새 공지' || s === '제출 필요'; }).length;
}
async function loadTerm(ctx) {
  const d = await quiet(Promise.all([import('../features/assessment/termdata.js'), import('../features/assessment/termmodel.js')]));
  if (!d) return;
  const pub = await quiet(d[0].listMyTermPubs(ctx).then(d[1].latestTermPub).then((p) => p || null));
  if (pub !== undefined) state.termPub = pub;
}
async function loadSeen(ctx) {
  const s = await quiet(ctx.F.getDoc(seenRef(ctx)));
  const server = s?.exists() ? s.data().seen || {} : {};
  const merged = { ...state.seen };
  for (const k in server) merged[k] = Math.max(Number(merged[k] || 0), Number(server[k] || 0));
  state.seen = merged;
}

let inflight = null;
/** 모든 항목을 한 번에 읽는다. 같은 로그인에서 여러 번 불러도 한 번만 읽는다(force 제외) */
export function loadNews(ctx, force = false) {
  if (state.ctx && state.ctx.sid === ctx.sid && state.ctx.g === ctx.g && (inflight || state.loaded) && !force) return inflight || Promise.resolve(counts());
  if (!state.ctx || state.ctx.sid !== ctx.sid || state.ctx.g !== ctx.g) { state.seen = {}; state.stamps = {}; state.notices = 0; state.termPub = null; }   // 같은 로그인에서 다시 읽을 때는 방금 기록한 값을 지키지 않고 서버 값과 큰 쪽을 쓴다
  state.ctx = ctx; state.loaded = false;
  inflight = Promise.all([loadStamps(ctx), loadNotices(ctx), loadTerm(ctx), loadSeen(ctx)]).then(() => { state.loaded = true; inflight = null; emit(); return counts(); });
  return inflight;
}

/** 항목을 열었다: 지금 있는 가장 새 자료까지 "본 것"으로 서버에 기록하고 N을 지운다(알림장·단원평가 안내·학습지 결과·학기 안내서) */
export function markSeen(ctx, key) {
  if (!state.ctx) return Promise.resolve();
  const v = key === 'term' ? ms(state.termPub?.pubAt) : latestStamp(state.stamps[key] || []);
  if (v <= Number(state.seen[key] || 0)) return Promise.resolve();   // 자료를 못 읽어 0이 나와도 본 기록을 되돌리지 않는다
  state.seen = { ...state.seen, [key]: v };
  emit();
  return ctx.F.setDoc(seenRef(ctx), { sid: ctx.sid, seen: state.seen, updatedAt: ctx.F.serverTimestamp() })
    .catch((e) => ctx.reportError(e, '본 기록 저장'));
}
/** 공지를 열어 읽음 기록이 바뀌었다 → 공지만 다시 읽는다 */
export async function refreshNotices(ctx) {
  if (!state.ctx) return;
  await loadNotices(ctx);
  emit();
}
