// 로그인과 역할(custom claims) 읽기. 교사: Google 로그인 / 학생: 번호+비밀번호(내부 이메일 s01@class.local).
import { Au } from './fb.js';
import { studentEmail } from './accounts.js';

export { checkStudentInput } from './accounts.js';

async function bootstrapTeacher(user) {
  const res = await fetch('/api/bootstrap-teacher', {
    method: 'POST',
    headers: { authorization: `Bearer ${await user.getIdToken()}` },
  });
  return res.ok;
}

/** 로그인 상태가 바뀔 때마다 cb({ user, role, sid })를 부른다. 로그아웃이면 cb(null). */
export function watchAuth(auth, cb, onError) {
  return Au.onAuthStateChanged(auth, async (user) => {
    try {
      if (!user) return cb(null);
      let { claims } = await user.getIdTokenResult();
      // 역할이 없는 Google 계정이면 한 번만 교사 권한 부여를 시도한다(교사 이메일이 아니면 403).
      const tried = `bootstrapTried:${user.uid}`;
      const isGoogle = user.providerData.some((p) => p.providerId === 'google.com');
      if (!claims.role && isGoogle && !sessionStorage.getItem(tried)) {
        sessionStorage.setItem(tried, '1');
        if (await bootstrapTeacher(user)) ({ claims } = await user.getIdTokenResult(true));
      }
      cb({ user, role: claims.role || null, sid: claims.sid || null, g: claims.g === 2 ? 2 : 1, rel: claims.rel || '' });
    } catch (e) {
      onError(e);
    }
  });
}

export async function signInTeacher(auth) {
  await Au.setPersistence(auth, Au.browserLocalPersistence);
  const provider = new Au.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return Au.signInWithPopup(auth, provider);
}

// ----- 학생 -----

/** 학생은 여러 명이 같은 기기를 쓰므로 브라우저(탭)를 닫으면 로그아웃되게 한다. */
export async function signInStudent(auth, number, password) {
  await Au.setPersistence(auth, Au.browserSessionPersistence);
  return Au.signInWithEmailAndPassword(auth, studentEmail(number), String(password).trim());
}

// ----- 학부모 -----

/** 학부모는 개인 기기를 쓰므로 로그인을 유지한다(코드가 재발급·만료되면 규칙이 바로 막는다). */
export async function signInParent(auth, code) {
  const res = await fetch('/api/parent-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token) throw Object.assign(new Error(body.error || '코드를 확인해 주세요.'), { code: res.status === 401 ? 'parent/bad-code' : 'parent/failed' });
  await Au.setPersistence(auth, Au.browserLocalPersistence);
  return Au.signInWithCustomToken(auth, body.token);
}

/** 에뮬레이터 전용: 가짜 Google 계정으로 로그인 (로컬 테스트 서버에서만 버튼이 보인다). */
export function signInEmulatorGoogle(auth, email) {
  const fake = JSON.stringify({ sub: `g-${email}`, email, email_verified: true });
  return Au.signInWithCredential(auth, Au.GoogleAuthProvider.credential(fake));
}

export function signOut(auth) {
  sessionStorage.clear();
  return Au.signOut(auth);
}
