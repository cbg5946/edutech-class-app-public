// 접속 닫기 (학생·학부모). 규칙(firestore.rules gate/students, students.active)·서버 함수(verify.js assertOpen)가 실제로 막고,
// 여기서는 막혔을 때 보여 줄 안내와 교사용 열기/닫기만 다룬다. STAGE26.md
import { h } from './ui.js';

/** 'ok' | 'closed'(학년 마감으로 모두 닫힘) | 'blocked'(이 학생만 막힘). 읽지 못한 이유가 막힘이 아니면 'ok' */
export async function checkAccess(ctx) {
  const { F, db } = ctx;
  try {
    const g = await F.getDoc(F.doc(db, 'gate', 'students'));
    if (g.exists() && g.data().open === false) return 'closed';
  } catch (e) { if (e?.code !== 'permission-denied') return 'ok'; }
  if (ctx.role === 'student' && ctx.sid) {
    try { await F.getDoc(F.doc(db, 'students', ctx.sid)); } catch (e) { if (e?.code === 'permission-denied') return 'blocked'; }
  }
  return 'ok';
}

export function blockedScreen(kind, onLogout) {
  return h('main', { class: 'card', id: 'access-blocked', role: 'alert' },
    h('h2', {}, kind === 'closed' ? '지금은 접속이 닫혀 있습니다' : '이 계정은 지금 쓸 수 없습니다'),
    h('p', {}, kind === 'closed' ? '학년이 끝나 학생·학부모 접속을 닫았습니다. 새 학년이 시작되면 선생님이 열어 줍니다.' : '선생님께 문의해 주세요.'),
    h('button', { type: 'button', class: 'btn', id: 'access-logout', onclick: onLogout }, '로그아웃'));
}

export async function loadGate(ctx) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'gate', 'students'));
  return !(s.exists() && s.data().open === false);
}
export const setGate = (ctx, open) => ctx.F.setDoc(ctx.F.doc(ctx.db, 'gate', 'students'), { open, updatedAt: ctx.F.serverTimestamp() });
