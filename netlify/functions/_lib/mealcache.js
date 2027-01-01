// 학급 공용 급식 저장본(Firestore mealCache/…, 서버만 읽고 씀). 나이스에서는 묶음마다 하루에 한 번만 받는다.
// 묶음 둘: 'window' = 오늘부터 31일(학생·학부모가 주로 보는 것), 'm_…_YYYY-MM' = 그 밖의 날짜를 고른 달.
// 여러 명이 동시에 열어도 트랜잭션 잠금을 잡은 한 요청만 받는다. 받기에 실패하면 전에 받은 것을 보이고 10분 뒤 다시 시도한다.
import { httpError } from './http.js';
import { monthRange, shiftDay, monthOf } from '../../../core/mealmodel.js';

export const WINDOW_DAYS = 31;
const LOCK_MS = 30 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/** 한국 시각의 오늘 'YYYY-MM-DD' */
export const kstToday = (now = Date.now()) => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);

/** 고른 날짜가 들어갈 묶음. 너무 먼 날짜는 거절 */
export function blockFor(date, today, school) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw httpError(400, '날짜 형식이 잘못되었습니다.');
  if (date < shiftDay(today, -400) || date > shiftDay(today, 200)) throw httpError(400, '1년 전부터 여섯 달 뒤까지만 볼 수 있습니다.');
  const end = shiftDay(today, WINDOW_DAYS - 1);
  if (date >= today && date <= end) return { id: 'window', from: today, to: end };
  const ym = monthOf(date);
  return { id: `m_${school.office}_${school.code}_${ym}`, ...monthRange(ym) };
}

const view = (d, stale) => ({ from: d.from, to: d.to, days: d.days, updated: d.day, stale });

/**
 * 저장본을 돌려주거나, 오늘 처음이면 fetchDays(from, to)로 받아 저장한다.
 * block: blockFor 결과, key: 학교('교육청/학교코드'). 학교가 바뀌면 예전 저장본은 쓰지 않는다.
 */
export async function cachedDays({ db, block, key, today, fetchDays, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const ref = db.doc(`mealCache/${block.id}`);
  for (let i = 0; i < 8; i++) {
    const step = await db.runTransaction(async (tx) => {
      const found = (await tx.get(ref)).data();
      const cur = found?.key === key ? found : null;
      if (cur?.days && cur.day === today) return { out: view(cur, false) };
      if (cur && cur.lockUntil > now()) {
        if (cur.days) return { out: view(cur, !!cur.failed) };
        return cur.failed ? { failed: cur.failed } : {};   // 다른 요청이 처음 받는 중이면 잠깐 기다린다
      }
      const lock = now() + LOCK_MS;
      tx.set(ref, { ...(cur || {}), key, lockUntil: lock });
      return { fetch: true, old: cur?.days ? cur : null, lock };
    });
    if (step.out) return step.out;
    if (step.failed) throw httpError(step.failed.status, step.failed.message, step.failed.code);
    if (step.fetch) {
      try {
        const days = await fetchDays(block.from, block.to);
        const doc = { key, day: today, from: block.from, to: block.to, days, lockUntil: 0 };
        await ref.set(doc);
        return view(doc, false);
      } catch (e) {
        const failed = { status: e.status || 500, message: e.status ? e.message : '급식 정보를 불러오지 못했습니다.', code: e.reason || 'neis-down' };
        await ref.set({ ...(step.old || {}), key, failed, lockUntil: now() + RETRY_MS });
        if (step.old) return view(step.old, true);
        throw e;
      }
    }
    await sleep(800);
  }
  throw httpError(503, '급식을 받아 오는 중입니다. 잠시 뒤 다시 열어 주세요.', 'neis-busy');
}
