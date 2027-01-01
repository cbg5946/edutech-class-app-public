// 공용 성취기준: 운영자 사이트의 파일(features/assessment/shared/criteria.json)을 모든 교사 앱이 읽어 와 자기 목록에 합친다.
// 학생 정보가 든 DB는 열지 않는다(공개 파일 1개만). 교사가 직접 고친 문구는 덮어쓰지 않고 물어본다. STAGE28.md
import { normCode } from './model.js';

export const SHARED_ORIGIN = 'https://classapp2027.netlify.app';
export const SHARED_PATH = '/features/assessment/shared/criteria.json';
const MAX_TEXT = 200;

/** 파일 내용 검사. 맞지 않으면 null. 코드가 같은 것은 앞의 것만 쓴다 */
export function parseShared(j) {
  if (!j || j.format !== 'edutech-criteria' || !Number.isFinite(j.v) || !Array.isArray(j.items)) return null;
  const seen = new Set();
  const items = [];
  for (const it of j.items) {
    const code = normCode(it?.code);
    const text = String(it?.text || '').trim().slice(0, MAX_TEXT);
    if (!code || code.length > 20 || !text || seen.has(code)) continue;
    seen.add(code);
    items.push({ code, subject: String(it.subject || '').slice(0, 10), text });
  }
  return { v: j.v, items };
}

/**
 * 공용 목록과 내 목록을 견준다.
 * add 새 코드 / update 내가 안 고친(origin==='shared') 것의 문구 바꿈 / mark 문구가 같아 공용 표시만 붙임 / conflicts 내가 고친 것
 * keep: { 코드: 내가 '유지'한 때의 공용 문구 } — 공용 문구가 그대로면 다시 묻지 않는다
 */
export function planShared(items, existing, keep = {}) {
  const byCode = new Map();
  for (const c of existing) { const k = normCode(c.code); if (k && !byCode.has(k)) byCode.set(k, c); }
  const plan = { add: [], update: [], mark: [], conflicts: [], same: 0 };
  for (const s of items) {
    const mine = byCode.get(s.code);
    if (!mine) plan.add.push(s);
    else if (mine.text === s.text) { if (mine.origin === 'shared') plan.same += 1; else plan.mark.push({ ...s, id: mine.id, subject: mine.subject || s.subject }); }
    else if (mine.origin === 'shared') plan.update.push({ ...s, id: mine.id });
    else if (keep[s.code] !== s.text) plan.conflicts.push({ ...s, id: mine.id, mine: mine.text, subject: mine.subject || s.subject });
  }
  return plan;
}

const body = (c) => ({ subject: c.subject || '', code: c.code, text: c.text, curriculum: '2022', origin: 'shared' });

/** 계획대로 저장(문서 하나에 쓰기 400개씩) */
export async function applyShared(ctx, rowsToWrite) {
  const { F, db } = ctx;
  for (let i = 0; i < rowsToWrite.length; i += 400) {
    const b = F.writeBatch(db);
    for (const c of rowsToWrite.slice(i, i + 400)) {
      const ref = c.id ? F.doc(db, 'criteria', c.id) : F.doc(F.collection(db, 'criteria'));
      b.set(ref, { ...body(c), updatedAt: F.serverTimestamp() });
    }
    await b.commit();
  }
}

/** 공용 파일 읽기. 운영자 사이트 → 안 되면 내 사이트에 들어 있는 사본 */
export async function fetchShared(fetchFn = fetch) {
  const urls = [];
  const here = typeof location !== 'undefined' ? location.origin : '';
  if (here !== SHARED_ORIGIN) urls.push(SHARED_ORIGIN + SHARED_PATH);
  urls.push(new URL('./shared/criteria.json', import.meta.url).href);
  for (const u of urls) {
    try {
      const r = await fetchFn(u, { cache: 'no-cache' });
      if (!r.ok) continue;
      const p = parseShared(await r.json());
      if (p) return p;
    } catch { /* 다음 주소 */ }
  }
  return null;
}

// 확인한 버전·'내 문구 유지' 기억은 교사 계정마다 따로 둔다(같은 기기에서 다른 계정으로 로그인해도 각자 받는다)
const keepKey = (uid) => `critKeep:${uid || ''}`;
const verKey = (uid) => `critSharedV:${uid || ''}`;
export const readKeep = (uid) => { try { return JSON.parse(localStorage.getItem(keepKey(uid)) || '{}'); } catch { return {}; } };
export const saveKeep = (k, uid) => localStorage.setItem(keepKey(uid), JSON.stringify(k));

/** 새 버전이면 안전한 것(새 코드·내가 안 고친 것)만 자동 반영. 충돌은 성취기준 탭에서 묻는다. 돌려주는 값: { v, added, updated, conflicts } 또는 null */
export async function syncShared(ctx, { force = false, list = null } = {}) {
  const shared = await fetchShared();
  if (!shared) return null;
  if (!force && localStorage.getItem(verKey(ctx.user?.uid)) === String(shared.v)) return null;
  const { listCriteria } = await import('./data.js');
  const plan = planShared(shared.items, list || await listCriteria(ctx), readKeep(ctx.user?.uid));
  await applyShared(ctx, [...plan.add, ...plan.update, ...plan.mark]);
  localStorage.setItem(verKey(ctx.user?.uid), String(shared.v));
  return { v: shared.v, total: shared.items.length, added: plan.add.length, updated: plan.update.length, conflicts: plan.conflicts };
}

/** 운영자용: 내 목록을 공용 파일 내용으로 */
export function exportShared(list) {
  const items = list.filter((c) => normCode(c.code) && c.text).sort((a, b) => normCode(a.code).localeCompare(normCode(b.code), 'ko'))
    .map((c) => ({ code: normCode(c.code), subject: c.subject || '', text: c.text }));
  return JSON.stringify({ format: 'edutech-criteria', v: Math.floor(Date.now() / 1000), items }, null, 1);
}
