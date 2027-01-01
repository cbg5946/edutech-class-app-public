// 학생 앱의 "새 소식(N)" 읽기·기억. 아이콘(메인)과 사이드바가 같은 값을 쓴다. 학부모(parentnews.js)와 같은 방식:
// 본 기록은 학생 계정별로 서버(studentSeen/{sid})에 저장해 기기가 달라도 같다.
import { getDay } from '../features/diary/data.js';
import { recentDates, todayStr } from '../features/diary/model.js';
import { listForStudent } from '../features/worksheet/data.js';
import { listExamsStudent } from '../features/assessment/data.js';
import { openRound } from '../features/survey/data.js';
import { STUDENT_NEWS_KEYS, countNew, latestStamp } from './studentnewsmodel.js';

const ms = (t) => t?.toMillis?.() || (typeof t === 'number' ? t : 0);
const seenRef = (ctx) => ctx.F.doc(ctx.db, 'studentSeen', ctx.sid);

const state = { ctx: null, stamps: {}, seen: {}, loaded: false };
const listeners = new Set();
const emit = () => listeners.forEach((f) => { try { f(counts()); } catch (e) { console.error(e); } });

/** 항목별 N 개수 */
export function counts() {
  const c = {};
  for (const k of STUDENT_NEWS_KEYS) c[k] = countNew(state.stamps[k] || [], state.seen[k]);
  return c;
}
/** 지금 알고 있는 새 소식 자료를 글자로. 다시 읽은 뒤 달라졌는지 견준다(refresh.js) */
export const snapshot = () => JSON.stringify(state.stamps);
export function onNews(cb) { listeners.add(cb); if (state.loaded) cb(counts()); return () => listeners.delete(cb); }

// 막힌 자료(permission-denied)는 없는 것(null), 못 읽은 것(인터넷 끊김 등)은 undefined → 앞서 읽은 값을 지킨다
const quiet = (p) => p.catch((e) => { if (e?.code === 'permission-denied') return null; console.error(e); return undefined; });

async function loadStamps(ctx) {
  const [days, ws, ex, round] = await Promise.all([
    quiet(Promise.all(recentDates(todayStr(), 7).map((d) => getDay(ctx, d)))),
    quiet(listForStudent(ctx)),
    quiet(listExamsStudent(ctx)),
    quiet(openRound(ctx)),
  ]);
  if (days !== undefined) state.stamps.diary = (days || []).filter((d) => d && d.published).map((d) => ms(d.updatedAt) || Date.parse(d.date) || 1);
  // 새로 열린 학습지·시험, 돌려받은 결과가 새 소식. 이미 제출한 것의 공개 시각은 결과 시각을 쓴다
  if (ws !== undefined) state.stamps.ws = (ws || []).flatMap((w) => [ms(w.updatedAt) || ms(w.createdAt) || 1, ...(w.result ? [ms(w.result.updatedAt) || 1] : [])]);
  if (ex !== undefined) state.stamps.exam = (ex || []).flatMap((e) => [ms(e.updatedAt) || ms(e.createdAt) || 1, ...(e.result ? [ms(e.result.updatedAt) || 1] : [])]);
  if (round !== undefined) state.stamps.story = round ? [ms(round.openedAt) || 1] : [];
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
  if (state.ctx && state.ctx.sid === ctx.sid && (inflight || state.loaded) && !force) return inflight || Promise.resolve(counts());
  if (!state.ctx || state.ctx.sid !== ctx.sid) { state.seen = {}; state.stamps = {}; }
  state.ctx = ctx; state.loaded = false;
  inflight = Promise.all([loadStamps(ctx), loadSeen(ctx)]).then(() => { state.loaded = true; inflight = null; emit(); return counts(); });
  return inflight;
}

/** 항목을 열었다: 지금 있는 가장 새 자료까지 "본 것"으로 서버에 기록하고 N을 지운다 */
export function markSeen(ctx, key) {
  if (!state.ctx || !STUDENT_NEWS_KEYS.includes(key)) return Promise.resolve();
  const v = latestStamp(state.stamps[key] || []);
  if (v <= Number(state.seen[key] || 0)) return Promise.resolve();   // 자료를 못 읽어 0이 나와도 본 기록을 되돌리지 않는다
  state.seen = { ...state.seen, [key]: v };
  emit();
  return ctx.F.setDoc(seenRef(ctx), { sid: ctx.sid, seen: state.seen, updatedAt: ctx.F.serverTimestamp() })
    .catch((e) => ctx.reportError(e, '본 기록 저장'));
}

/** 항목 화면을 열 때 부른다: 소식을 읽은 뒤 본 것으로 기록 */
export const opened = (ctx, key) => loadNews(ctx).then(() => markSeen(ctx, key)).catch(() => {});
