// 학기 안내서(20단계, STAGE20.md) 계산: 순수 함수만. 시험: tests/termreport.test.mjs.
// 보호자 안내문(parentReports, PR 66)을 학기 단위로 모아 과목 탭으로 보여 준다. 점수·퍼센트·반 비교·수준 이름은 어디에도 저장·표시하지 않는다.
import { critSubject, autoText, isAutoText } from './model.js';

export const TERM_SUBJECTS = [
  { key: 'kor', name: '국어' }, { key: 'mat', name: '수학' }, { key: 'soc', name: '사회' }, { key: 'sci', name: '과학' }, { key: 'eng', name: '영어' },
];
export const TR_LIMIT = { crit: 24, label: 100, text: 400, top: 3, perSub: 2, timeline: 12, unit: 40 };
export const TERM_RE = /^\d{4}-[12]$/;
const LEVELS = ['reach', 'support', 'focus', 'ref'];
const SHOWN = ['reach', 'support', 'focus'];   // 막대·타임라인에 나오는 단계(참고용 ref는 뺀다)

const clip = (s, n) => String(s || '').trim().slice(0, n);
const ms = (t) => (typeof t === 'number' ? t : t?.toMillis?.() || 0);

/** 학년도·날짜로 기본 학기: 3~7월 1학기, 8월~다음 해 2월 2학기 → '2027-1'. 1·2월은 앞 학년도의 2학기 */
export function defaultTerm(year, now = new Date()) {
  const m = now.getMonth() + 1;
  const y = Number(year) || now.getFullYear();
  return m >= 3 && m <= 7 ? `${y}-1` : `${y}-2`;
}
export const termLabel = (term) => { const [y, s] = String(term).split('-'); return `${y}학년도 ${s}학기`; };

/** 성취기준 하나가 들어갈 과목 칸(5과목 밖이면 null → 안내서에서 제외) */
export function termSubjectKey(c) {
  const name = String(c.subj || '').trim() || critSubject({ code: c.code });
  return TERM_SUBJECTS.find((s) => s.name === name)?.key || null;
}

/**
 * 안내문(공개·확인된 것, 최근 먼저)을 성취기준 코드별로 합친다. 같은 코드가 여러 평가에 있으면 가장 최근 평가의 단계를 쓰고,
 * 최근 것이 참고용(ref)인데 다른 평가에 판정이 있으면 그쪽을 쓴다. age = 그 단계를 준 안내문의 순서(0이 가장 최근).
 */
export function mergeTermCrit(reports) {
  const map = new Map();
  reports.forEach((r, age) => {
    for (const c of r.crit || []) {
      if (!c.code || !LEVELS.includes(c.level)) continue;
      const cur = map.get(c.code);
      if (!cur || (cur.level === 'ref' && c.level !== 'ref')) map.set(c.code, { code: c.code, label: c.label, level: c.level, subj: c.subj || '', unit: c.unit || '', eid: r.eid || '', age });
    }
  });
  return [...map.values()];
}

const LV_ORDER = { reach: 0, support: 1, focus: 2, ref: 3 };
const byRecent = (a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || a.age - b.age || String(a.code).localeCompare(String(b.code), 'ko');
/** 과목마다 첫 번째 것부터 번갈아 고른다(강조한 줄은 언제나 앞). 한 과목이 종합 추천을 다 차지하지 않게 */
function spread(rows) {
  const seen = {};
  return rows.map((c, i) => { const k = termSubjectKey(c) || ''; seen[k] = (seen[k] || 0) + 1; return { c, i, turn: c.pin ? 0 : seen[k] }; })
    .sort((a, b) => a.turn - b.turn || a.i - b.i).map((x) => x.c);
}
/**
 * 자동 추천(점수 없이 단계 순서로): 강점 = reach 중 강조(pin)·최근 평가 우선, 보완 = focus → support 순.
 * 같은 단계 안에서는 과목을 번갈아 고르고, 동률은 최근 평가 → 코드 순. 참고용(ref)·숨긴 줄은 뺀다. 돌려줌 { good:[code], more:[code] }
 */
export function recommend(crit, n = TR_LIMIT.perSub) {
  const of = (lv) => spread(crit.filter((c) => !c.hide && c.level === lv).sort(byRecent)).map((c) => c.code);
  return { good: of('reach').slice(0, n), more: [...of('focus'), ...of('support')].slice(0, n) };
}

/** 한 학생의 학기 초안. reports: 그 학생의 공개된 안내문(최근 먼저). 안내문이 없는 과목은 만들지 않는다("준비 중") */
export function termReportDraft(reports) {
  const merged = mergeTermCrit(reports);
  const subs = {};
  const all = [];
  for (const s of TERM_SUBJECTS) {
    const crit = merged.filter((c) => termSubjectKey(c) === s.key)
      .sort((a, b) => String(a.code).localeCompare(String(b.code), 'ko')).slice(0, TR_LIMIT.crit)
      .map((c) => ({ ...c, src: c.label, hide: false, pin: false }));
    if (!crit.length) continue;
    // 집에서 할 활동: 이 과목이 들어 있는 가장 최근 안내문의 것
    const tip = reports.find((r) => r.tip && (r.crit || []).some((c) => termSubjectKey(c) === s.key))?.tip || '';
    subs[s.key] = { publish: false, crit: crit.map(({ age, ...c }) => c), note: '', ...autoText(crit), tip, tipSrc: tip };
    all.push(...crit);
  }
  return { note: '', subs, top: { ...recommend(all, TR_LIMIT.top), edited: false } };
}

/** 새 안내문이 생겼을 때 기존 초안에 반영: 교사가 고친 글·숨김·강조·직접 바꾼 단계는 지키고, 나머지(단계·제목·자동 글·종합 추천)는 최신 평가로 고친다 */
export function refreshTermDraft(old, reports) {
  const fresh = termReportDraft(reports);
  if (!old?.subs) return fresh;
  const subs = {};
  for (const [k, ns] of Object.entries(fresh.subs)) {
    const os = old.subs[k];
    if (!os) { subs[k] = ns; continue; }
    const had = new Map((os.crit || []).map((c) => [c.code, c]));
    const crit = ns.crit.map((c) => {
      const o = had.get(c.code);
      if (!o) return c;
      const label = o.src && o.src === o.label ? c.label : o.label;   // src = 안내문에서 온 제목. 제목을 고쳤거나 예전 초안(src 없음)이면 그대로
      return { ...c, label, hide: !!o.hide, pin: !!o.pin, ...(o.edited ? { level: o.level, edited: true } : {}) };
    });
    const auto = autoText(crit);
    subs[k] = {
      ...ns,
      publish: !!os.publish, note: os.note || '',
      good: isAutoText(os.good || '', os, 'good') ? auto.good : os.good, more: isAutoText(os.more || '', os, 'more') ? auto.more : os.more,
      tip: (os.tip || '') === (os.tipSrc || '') ? ns.tip : os.tip,
      crit,
    };
  }
  const all = Object.values(subs).flatMap((s) => s.crit);
  const codes = new Set(all.map((c) => c.code));
  const keep = (l) => (l || []).filter((cd) => codes.has(cd)).slice(0, TR_LIMIT.top);
  if (old.top?.edited) return { note: old.note || '', subs, top: { good: keep(old.top.good), more: keep(old.top.more), edited: true } };
  const age = new Map(mergeTermCrit(reports).map((c) => [c.code, c.age]));
  return { note: old.note || '', subs, top: { ...recommend(all.map((c) => ({ ...c, age: age.get(c.code) || 0 })), TR_LIMIT.top), edited: false } };
}

/** 과목 하나의 배운 내용 제목을 지금 안내문의 문구로 되돌린다(예전 초안에 남은 잘못된 문구 바로잡기). 자동 글도 새 제목으로 */
export function resetLabels(sub, reports) {
  const now = new Map(mergeTermCrit(reports).map((c) => [c.code, c.label]));
  const crit = sub.crit.map((c) => (now.has(c.code) ? { ...c, label: now.get(c.code), src: now.get(c.code) } : c));
  const auto = autoText(crit);
  return { ...sub, crit, good: isAutoText(sub.good || '', sub, 'good') ? auto.good : sub.good, more: isAutoText(sub.more || '', sub, 'more') ? auto.more : sub.more };
}

/** 저장 전 정리(초안): 글자 수·개수 제한, 허용된 과목·단계만. 숨긴 줄은 초안에는 남긴다(교사가 되살릴 수 있게). 규칙(validTermReport)과 같은 상한 */
export function cleanTermReport(r) {
  const subs = {};
  for (const s of TERM_SUBJECTS) {
    const d = r?.subs?.[s.key];
    if (!d) continue;
    subs[s.key] = {
      publish: d.publish === true,
      crit: (d.crit || []).filter((c) => LEVELS.includes(c.level) && clip(c.label, 1) && clip(c.code, 1)).slice(0, TR_LIMIT.crit).map((c) => ({
        code: clip(c.code, 20), label: clip(c.label, TR_LIMIT.label), level: c.level, unit: clip(c.unit, TR_LIMIT.unit), eid: clip(c.eid, 40),
        ...(c.src ? { src: clip(c.src, TR_LIMIT.label) } : {}), hide: c.hide === true, pin: c.pin === true, ...(c.edited ? { edited: true } : {}),
      })),
      note: clip(d.note, TR_LIMIT.text), good: clip(d.good, TR_LIMIT.text), more: clip(d.more, TR_LIMIT.text), tip: clip(d.tip, TR_LIMIT.text), ...(d.tipSrc ? { tipSrc: clip(d.tipSrc, TR_LIMIT.text) } : {}),
    };
  }
  const codes = new Set(Object.values(subs).flatMap((s) => s.crit.map((c) => c.code)));
  const pick = (l) => [...new Set((l || []).filter((cd) => codes.has(cd)))].slice(0, TR_LIMIT.top);
  return { note: clip(r?.note, TR_LIMIT.text), subs, top: { good: pick(r?.top?.good), more: pick(r?.top?.more), ...(typeof r?.top?.edited === 'boolean' ? { edited: r.top.edited } : {}) } };
}

/** 보호자에게 갈 모양의 과목(숨긴 줄 뺌, 교사 전용 값 뺌). 변경 비교와 공개본이 같은 모양을 쓴다 */
const pubShape = (d) => ({
  crit: (d.crit || []).filter((c) => !c.hide).map((c) => ({ code: c.code, label: c.label, level: c.level, pin: !!c.pin, unit: c.unit || '' })),
  note: d.note || '', good: d.good || '', more: d.more || '', tip: d.tip || '',
});
const strip = (c) => ({ code: c.code, label: c.label, level: c.level, pin: !!c.pin, unit: c.unit || '' });
const pubSubShape = (p) => ({ crit: (p.crit || []).map(strip), note: p.note || '', good: p.good || '', more: p.more || '', tip: p.tip || '' });

/** 초안의 한 과목이 공개본과 다른가(공개본에 그 과목이 없으면 보여 줄 줄이 있을 때 true) */
export function diffSubjectChanged(draftSub, pubSub) {
  if (!draftSub) return false;
  const a = pubShape(draftSub);
  if (!pubSub) return a.crit.length > 0;
  return JSON.stringify(a) !== JSON.stringify(pubSubShape(pubSub));
}
/** 초안에서 공개 대상이면서 변경이 있는 과목 key 목록 */
export function changedSubjects(draft, pub) {
  return TERM_SUBJECTS.map((s) => s.key).filter((k) => draft?.subs?.[k]?.publish && diffSubjectChanged(draft.subs[k], pub?.subs?.[k]));
}
/** 변경은 있지만 공개 표시를 하지 않은 과목(공개 대기 후보) */
export const pendingSubjects = (draft, pub) => TERM_SUBJECTS.map((s) => s.key).filter((k) => draft?.subs?.[k] && diffSubjectChanged(draft.subs[k], pub?.subs?.[k]));

/** 공개본에 넣을 종합 추천: 공개된 과목에 있는 것만. 교사가 직접 고르지 않았으면 빈자리를 공개된 과목에서 채운다 */
function pubTop(draft, subs) {
  const crit = Object.values(subs).flatMap((s) => s.crit || []);
  const rec = draft.top?.edited === false ? recommend(crit, TR_LIMIT.top) : { good: [], more: [] };
  const fits = { good: (lv) => lv === 'reach', more: (lv) => lv === 'support' || lv === 'focus' };
  const list = (w) => {
    const level = new Map(crit.map((c) => [c.code, c.level]));
    return [...new Set([...(draft.top?.[w] || []), ...rec[w]])].filter((cd) => fits[w](level.get(cd))).slice(0, TR_LIMIT.top);
  };
  return { good: list('good'), more: list('more') };
}
/** 과목은 그대로인데 종합 탭(선생님 한마디·추천 내용)만 바뀌었는가. 공개본이 있을 때만 */
export function summaryChanged(draft, pub) {
  if (!draft || !pub?.published || !Object.keys(pub.subs || {}).length) return false;
  const top = pubTop(draft, pub.subs);
  const old = { good: pub.top?.good || [], more: pub.top?.more || [] };
  return clip(draft.note, TR_LIMIT.text) !== (pub.note || '') || JSON.stringify(top) !== JSON.stringify(old);
}
/** 지금 공개하면 보호자 화면이 바뀌는 학생인가 */
export const canPublish = (draft, pub) => changedSubjects(draft, pub).length > 0 || summaryChanged(draft, pub);

const counts = (crit) => Object.fromEntries(SHOWN.map((lv) => [lv, crit.filter((c) => c.level === lv).length]));
/** 이번 공개에서 좋아졌는가: 이전 공개본보다 reach 비중이 늘었거나 focus 비중이 줄었으면 'up', 아니면 'flat'. 'down'은 만들지 않는다 */
export function trendOf(newCrit, oldCrit) {
  if (!oldCrit?.length) return 'flat';
  const a = counts(newCrit); const b = counts(oldCrit);
  const ta = a.reach + a.support + a.focus; const tb = b.reach + b.support + b.focus;
  if (!ta || !tb) return 'flat';
  return a.reach / ta > b.reach / tb + 1e-9 || a.focus / ta < b.focus / tb - 1e-9 ? 'up' : 'flat';
}

/**
 * 초안 → 새 공개본(순수 함수). 공개 표시(publish)가 켜지고 바뀐 과목만 새로 쓰고, 나머지 과목은 이전 공개본을 그대로 잇는다.
 * nowTs: 공개 시각(Firestore Timestamp, 시험에서는 숫자). 돌려줌 { pub, changed:[과목 key] } — 바뀐 과목도 종합 변경도 없으면 null(종합만 바뀌면 changed는 빈 배열).
 */
export function buildPubFromDraft(draft, oldPub, nowTs, { term = '', sid = '', by = '' } = {}) {
  const changed = changedSubjects(draft, oldPub);
  if (!changed.length && !summaryChanged(draft, oldPub)) return null;
  const pubVer = (oldPub?.pubVer || 0) + 1;
  const subs = { ...(oldPub?.subs || {}) };
  const subsPubAt = { ...(oldPub?.subsPubAt || {}) };
  const trend = Object.fromEntries((oldPub?.summaryCard?.subjects || []).map((s) => [s.key, s.trend]));
  for (const k of changed) {
    const shape = pubShape(draft.subs[k]);
    const old = oldPub?.subs?.[k];
    const prevBy = Object.fromEntries((old?.crit || []).map((c) => [c.code, c.level]));
    const crit = shape.crit.map((c) => (prevBy[c.code] ? { ...c, prev: { level: prevBy[c.code] } } : c));
    const entry = { pubVer, pubAt: nowTs, byCode: Object.fromEntries(shape.crit.map((c) => [c.code, c.level])) };
    subs[k] = { pubAt: nowTs, ...shape, crit, timeline: [...(old?.timeline || []), entry].slice(-TR_LIMIT.timeline) };
    subsPubAt[k] = nowTs;
    trend[k] = trendOf(shape.crit, old?.crit);
  }
  const summaryCard = { subjects: TERM_SUBJECTS.filter((s) => subs[s.key]).map((s) => ({ key: s.key, ...counts(subs[s.key].crit), trend: trend[s.key] === 'up' ? 'up' : 'flat' })) };
  return {
    pub: { term, sid, pubVer, pubAt: nowTs, pubBy: by, published: true, subsPubAt, summaryCard, subs, top: pubTop(draft, subs), note: clip(draft.note, TR_LIMIT.text) },
    changed,
  };
}

/** 과목 하나의 공개를 취소한 공개본(pubVer는 그대로, 알림 없음). 과목이 모두 없어지면 published:false */
export function withoutSubject(pub, key) {
  const subs = { ...pub.subs }; delete subs[key];
  const subsPubAt = { ...pub.subsPubAt }; delete subsPubAt[key];
  const codes = new Set(Object.values(subs).flatMap((s) => s.crit.map((c) => c.code)));
  const keep = (l) => (l || []).filter((cd) => codes.has(cd));
  return {
    ...pub, subs, subsPubAt,
    summaryCard: { subjects: (pub.summaryCard?.subjects || []).filter((s) => s.key !== key) },
    top: { good: keep(pub.top?.good), more: keep(pub.top?.more) },
    published: Object.keys(subs).length > 0,
  };
}

/** 공지 본문에 넣는 "국어·수학" 요약(여러 학생의 바뀐 과목 key를 합쳐서) */
export function publishedSubjectSummary(keys) {
  const set = new Set(keys);
  return TERM_SUBJECTS.filter((s) => set.has(s.key)).map((s) => s.name).join('·');
}

/** 알림을 받을 기기가 없는 학생 수(pushDevices/{sid}.n이 0이거나 문서가 없음) */
export const countUnregisteredParents = (sids, devices = {}) => sids.filter((sid) => !(Number(devices[sid]?.n) > 0)).length;

/** 학부모: 여러 학기 공개본 중 보여 줄 것(가장 최근에 공개된 학기) */
export const latestTermPub = (list) => [...list].filter((p) => p.published).sort((a, b) => ms(b.pubAt) - ms(a.pubAt))[0] || null;

/** 마지막으로 본 기록({v, at}) 이후 새로 들어온 과목 key. 기록이 없으면 빈 목록(처음 보는 보호자에게 "새로"를 붙이지 않는다) */
export function newSubjectsSince(pub, seen) {
  if (!seen) return [];
  return TERM_SUBJECTS.map((s) => s.key).filter((k) => pub.subsPubAt?.[k] && ms(pub.subsPubAt[k]) > Number(seen.at || 0));
}
/** NEW 뱃지를 보일까: 본 적이 없거나 마지막으로 본 회차보다 새 회차일 때 */
export const hasNewVersion = (pub, seen) => !seen || Number(seen.v || 0) < Number(pub.pubVer || 0);

/** 타임라인: 과목의 공개 회차(가로축)와 성취기준(세로축). 한 번도 판정하지 않은 줄은 빼고 untested로 따로 알린다. 셀은 그 회차에 판정이 있을 때만. up = 직전 회차보다 단계가 오른 셀 */
export function timelineRows(sub) {
  const tl = sub.timeline || [];
  const rank = (lv) => ({ reach: 3, support: 2, focus: 1 }[lv] || 0);
  const judged = (c) => tl.some((t) => rank(t.byCode?.[c.code]));
  return (sub.crit || []).filter(judged).map((c) => ({
    code: c.code, label: c.label,
    cells: tl.map((t, i) => {
      const level = t.byCode?.[c.code] || '';
      const before = i ? tl[i - 1].byCode?.[c.code] : '';
      return { level, up: !!(level && before && rank(level) > rank(before)) };
    }),
  }));
}

/** 푼 문항이 적어 한 번도 수준을 정하지 않은 내용의 제목 */
export const untested = (sub) => (sub.crit || []).filter((c) => !(sub.timeline || []).some((t) => RANK[t.byCode?.[c.code]])).map((c) => c.label);

/* ---- 종합 탭: 학생의 성장(여러 회차 비교). 점수·퍼센트는 만들지 않고 단계 개수만 막대 비율에 쓴다 ---- */
const topic = (n) => { const c = String(n).charCodeAt(n.length - 1) - 0xac00; return n + (c >= 0 && c % 28 ? '은' : '는'); };   // 은/는
const RANK = { reach: 3, support: 2, focus: 1 };
const monthKey = (t) => { const v = ms(t); if (!v) return ''; const d = new Date(v); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const GROWTH_MONTHS = 6;   // 그래프에 그리는 최근 달 수(휴대폰 너비)

/**
 * 과목 × 달 막대 자료. 같은 달에 여러 번이면 그 달의 마지막 회차. 평가가 없는 달은 null(빈칸).
 * 돌려줌 { months:[{key,label}], rows:[{key,name,rounds,cells:[{reach,support,focus}|null]}] } (공개된 과목만, 달은 최근 GROWTH_MONTHS개)
 */
export function growthGrid(pub) {
  const per = TERM_SUBJECTS.filter((s) => pub.subs?.[s.key]).map((s) => {
    const tl = pub.subs[s.key].timeline || [];
    const byMonth = new Map();
    for (const t of tl) {
      const k = monthKey(t.pubAt); if (!k) continue;
      const v = Object.values(t.byCode || {});
      byMonth.set(k, { reach: v.filter((x) => x === 'reach').length, support: v.filter((x) => x === 'support').length, focus: v.filter((x) => x === 'focus').length });
    }
    return { key: s.key, name: s.name, rounds: tl.length, byMonth };
  });
  const months = [...new Set(per.flatMap((p) => [...p.byMonth.keys()]))].sort().slice(-GROWTH_MONTHS);
  return {
    months: months.map((k) => ({ key: k, label: `${Number(k.slice(5))}월` })),
    rows: per.map((p) => ({ key: p.key, name: p.name, rounds: p.rounds, cells: months.map((k) => p.byMonth.get(k) || null) })),
  };
}

/** 처음 → 지금 표 자료: 평가가 2번 이상인 과목에서 처음 판정과 가장 최근 판정이 모두 있는 성취기준. 좋아진 것(up)을 앞에, 다음에 다시 살펴보면 좋은 것(down: 부드러운 말로만 알림), 그대로인 것 순서, 최대 limit개 */
export function growthItems(pub, limit = 8) {
  const out = [];
  for (const s of TERM_SUBJECTS) {
    const tl = pub.subs?.[s.key]?.timeline || [];
    if (tl.length < 2) continue;
    for (const c of pub.subs[s.key].crit || []) {
      const idx = tl.map((t, i) => (RANK[t.byCode?.[c.code]] ? i : -1)).filter((i) => i >= 0);
      if (idx.length < 2) continue;
      const from = tl[idx[0]].byCode[c.code]; const to = tl[idx[idx.length - 1]].byCode[c.code];
      out.push({ key: s.key, subj: s.name, code: c.code, label: c.label, from, to, up: RANK[to] > RANK[from], down: RANK[to] < RANK[from] });
    }
  }
  const order = (x) => (x.up ? 0 : x.down ? 1 : 2);   // 좋아진 것 → 다시 살펴볼 것 → 그대로
  return out.sort((a, b) => order(a) - order(b)).slice(0, limit);
}

/** 성장 글(보호자용 쉬운 말). 내려간 내용은 "다시 살펴보면 좋은 내용"으로 부드럽게만 알린다(강조·색 없음). 평가가 한 번뿐인 과목은 "다음 평가부터". 돌려줌 { title, lines:[글] } */
export function growthText(pub) {
  const subs = TERM_SUBJECTS.filter((s) => pub.subs?.[s.key]);
  if (!subs.length) return { title: '', lines: [] };
  const many = subs.filter((s) => (pub.subs[s.key].timeline || []).length >= 2);
  const once = subs.filter((s) => (pub.subs[s.key].timeline || []).length < 2);
  if (!many.length) return { title: '첫 단원평가 결과를 모았어요', lines: ['자란 모습은 평가를 한 번 더 보면 알 수 있어요. 다음 평가부터 보여 드릴게요.'] };
  const upBy = {}; const downBy = {};
  for (const g of growthItems(pub, 999)) { if (g.up) upBy[g.key] = (upBy[g.key] || 0) + 1; if (g.down) downBy[g.key] = (downBy[g.key] || 0) + 1; }
  const lines = many.map((s) => {
    const up = upBy[s.key]; const down = downBy[s.key];
    if (up && down) return `${topic(s.name)} 처음보다 좋아진 내용이 ${up}가지 있고, 다시 살펴보면 좋은 내용이 ${down}가지 있어요.`;
    if (up) return `${topic(s.name)} 처음보다 좋아진 내용이 ${up}가지 있어요.`;
    if (down) return `${topic(s.name)} 잘하는 내용을 이어 가고 있고, 다시 살펴보면 좋은 내용이 ${down}가지 있어요.`;
    return `${topic(s.name)} 잘하는 내용을 꾸준히 이어 가고 있어요.`;
  });
  if (once.length) lines.push(`${topic(once.map((s) => s.name).join('·'))} 첫 평가라서 다음 평가부터 변화를 보여 드릴게요.`);
  return { title: '한 학기 동안 이렇게 자랐어요', lines };
}
