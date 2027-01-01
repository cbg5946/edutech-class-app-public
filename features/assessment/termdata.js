// 학기 안내서 Firestore 읽기·쓰기(20단계, STAGE20.md). 계산은 termmodel.js.
// 컬렉션: termReports/{term}_{sid}(교사 초안), termReportsPub/{term}_{sid}(공개본: 학부모는 공개된 자녀 것만 읽음).
// 이 앱에는 서버 트랜잭션이 없어서 공개는 교사 브라우저에서 학생마다 Firestore 트랜잭션으로 한다(교사 1명이 쓰는 앱이라 충돌이 드물다).
import { cleanTermReport, buildPubFromDraft, withoutSubject, publishedSubjectSummary, TERM_SUBJECTS } from './termmodel.js';

const tid = (term, sid) => `${term}_${sid}`;
const ms = (t) => t?.toMillis?.() || 0;

/** 교사: 학기 하나의 자료 — 학생별 공개된 안내문(최근 먼저), 초안, 공개본, 푸시 기기 수 */
export async function loadTermData(ctx, term) {
  const { F, db } = ctx;
  const [pr, dr, pb, dev] = await Promise.all([
    F.getDocs(F.collection(db, 'parentReports')),
    F.getDocs(F.query(F.collection(db, 'termReports'), F.where('term', '==', term))),
    F.getDocs(F.query(F.collection(db, 'termReportsPub'), F.where('term', '==', term))),
    F.getDocs(F.collection(db, 'pushDevices')).catch(() => ({ docs: [] })),
  ]);
  const reports = {};
  for (const d of pr.docs) {
    const r = d.data();
    if (r.published === true) (reports[r.sid] ||= []).push({ id: d.id, ...r });
  }
  for (const l of Object.values(reports)) l.sort((a, b) => ms(b.pubAt) - ms(a.pubAt));
  return {
    reports,
    drafts: Object.fromEntries(dr.docs.map((d) => [d.data().sid, d.data()])),
    pubs: Object.fromEntries(pb.docs.map((d) => [d.data().sid, d.data()])),
    devices: Object.fromEntries(dev.docs.map((d) => [d.id, d.data()])),
  };
}

/** 교사: 초안 저장. map: {sid: {note, subs, top}}. pubVer는 이미 공개된 회차를 그대로 둔다 */
export async function saveTermDrafts(ctx, term, map, existing = {}) {
  const { F, db, user } = ctx;
  const list = Object.entries(map);
  for (let i = 0; i < list.length; i += 400) {
    const b = F.writeBatch(db);
    for (const [sid, r] of list.slice(i, i + 400)) {
      b.set(F.doc(db, 'termReports', tid(term, sid)), { ...cleanTermReport(r), term, sid, pubVer: existing[sid]?.pubVer || 0, updatedAt: F.serverTimestamp(), updatedBy: user?.uid || '' });
    }
    await b.commit();
  }
}

async function callPush(ctx, nid) {
  const res = await fetch('/api/notice-push', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify({ nid, mode: 'all' }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `알림 보내기 실패 (HTTP ${res.status})`);
  return out;
}

/**
 * 교사: 학생들의 안내서를 공개(최신화). 학생마다 트랜잭션으로 공개본을 덮어쓰고(pubVer 1씩 증가, 과목별 timeline에 한 줄 추가),
 * 초안의 공개 표시를 끈다. 바뀐 학생이 하나도 없으면 아무것도 하지 않는다.
 * sendNotice면 실제로 공개된 학생만 대상으로 공지(kind:'termreport')를 만들고 알림을 보낸다.
 * 돌려줌 { published:[sid], skipped:[sid], changed:[과목 key], nid, push:{…}|null, pushError:'' }
 */
export async function publishTerm(ctx, { term, sids, sendNotice }) {
  const { F, db, user } = ctx;
  const published = []; const skipped = []; const changed = new Set();
  for (const sid of sids) {
    const out = await F.runTransaction(db, async (tx) => {
      const dref = F.doc(db, 'termReports', tid(term, sid));
      const pref = F.doc(db, 'termReportsPub', tid(term, sid));
      const [ds, ps] = await Promise.all([tx.get(dref), tx.get(pref)]);
      if (!ds.exists()) return null;
      const draft = ds.data();
      const built = buildPubFromDraft(draft, ps.exists() ? ps.data() : null, F.Timestamp.now(), { term, sid, by: user?.uid || '' });
      if (!built) return null;
      tx.set(pref, built.pub);
      tx.update(dref, {
        pubVer: built.pub.pubVer, updatedAt: F.serverTimestamp(),
        subs: Object.fromEntries(Object.entries(draft.subs || {}).map(([k, s]) => [k, { ...s, publish: false }])),
      });
      return built.changed;
    });
    if (out) { published.push(sid); out.forEach((k) => changed.add(k)); } else skipped.push(sid);
  }
  const res = { published, skipped, changed: [...changed], nid: '', push: null, pushError: '' };
  if (!sendNotice || !published.length) return res;
  const nid = F.doc(F.collection(db, 'notices')).id;
  await F.setDoc(F.doc(db, 'notices', nid), {
    title: '학기 안내서가 새로 정리되었어요',
    body: `자녀의 학기 안내서에 ${publishedSubjectSummary(res.changed) || '새'} 내용이 들어왔어요. 아래 "안내서 열기"를 눌러 확인해 주세요.`,
    audience: 'some', sids: published, files: [], published: true,
    kind: 'termreport', termReportLink: { term },
    createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
  });
  res.nid = nid;
  try { res.push = await callPush(ctx, nid); } catch (e) { res.pushError = String(e.message || e); }
  return res;
}

/** 교사: 과목 하나 공개 취소(공개본에서 그 과목을 지움, 알림 없음). 이력(timeline)도 함께 사라진다 */
export async function unpublishTermSubject(ctx, term, sid, key) {
  const { F, db } = ctx;
  await F.runTransaction(db, async (tx) => {
    const ref = F.doc(db, 'termReportsPub', tid(term, sid));
    const s = await tx.get(ref);
    if (!s.exists() || !s.data().subs?.[key]) return;
    tx.set(ref, withoutSubject(s.data(), key));
  });
}

/** 학부모: 내 자녀의 공개된 학기 안내서(규칙: sid·published 조건이 있는 목록 조회만 허용) */
export async function listMyTermPubs(ctx) {
  const { F, db, sid } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'termReportsPub'), F.where('sid', '==', sid), F.where('published', '==', true)));
  return snap.docs.map((d) => d.data());
}

export { TERM_SUBJECTS };
