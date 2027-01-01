// 서버 함수 공통: Firebase Admin 초기화, ID 토큰 검증, 역할 확인.
// firebase-admin은 13.x를 쓴다. 14.x는 Node 22 이상과 ESM 전용 jose가 필요해 Netlify 함수 실행 환경에 따라 시작하자마자 멈춘다(2026-12-10 확인).
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { httpError } from './http.js';

export { json, errorResponse, httpError } from './http.js';

export function adminApp() {
  if (getApps().length) return getApps()[0];
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  // 로컬 테스트(에뮬레이터)에서는 서비스 계정 없이 프로젝트 ID만으로 동작한다.
  if (!sa) {
    if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) throw httpError(500, 'FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.');
    return initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-edutech' });
  }
  return initializeApp({ credential: cert(JSON.parse(sa)) });
}

export const adminAuth = () => getAuth(adminApp());

/** Authorization: Bearer <ID 토큰>을 검증한다. role을 주면 그 역할만 통과. */
export async function verifyRequest(req, { role } = {}) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer (.+)$/);
  if (!m) throw httpError(401, '로그인이 필요합니다.');
  let token;
  try {
    token = await adminAuth().verifyIdToken(m[1], true);
  } catch {
    throw httpError(401, '로그인 정보가 유효하지 않습니다. 다시 로그인하세요.');
  }
  if (role && token.role !== role) throw httpError(403, '권한이 없습니다.');
  if (token.role === 'student' || token.role === 'parent') await assertOpen(token);
  return token;
}

/** 접속 닫기(gate/students.open === false)와 비활성 학생(students/{sid}.active === false)을 서버 함수에서도 막는다. 규칙(firestore.rules)과 같은 기준 */
export async function assertOpen(token) {
  const db = getFirestore(adminApp());
  const [gate, stu] = await Promise.all([db.doc('gate/students').get(), token.sid ? db.doc(`students/${token.sid}`).get() : Promise.resolve(null)]);
  if (gate.exists && gate.data().open === false) throw httpError(403, '지금은 학생·학부모 접속이 닫혀 있습니다. 선생님께 문의하세요.');
  if (token.role === 'student' && stu?.exists && stu.data().active === false) throw httpError(403, '이 계정은 지금 쓸 수 없습니다. 선생님께 문의하세요.');
}
