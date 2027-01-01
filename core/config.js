// /api/config에서 공개 설정을 받아 Firebase를 초기화한다.
import { A, Au, F } from './fb.js';

/** name을 주면 따로 이름 붙은 앱으로 만든다(워드클라우드 참여 화면: 같은 기기의 교사·학생 로그인과 섞이지 않게). */
export async function initFirebase(name) {
  let cfg;
  try {
    // index.html이 미리 시작해 둔 요청이 있으면 그것을 한 번만 쓴다(이름 붙은 앱·재시도는 새로 요청)
    const early = !name && window.__cfg;
    if (early) window.__cfg = null;
    const res = (early && await early) || await fetch('/api/config', { cache: 'no-store' });
    cfg = await res.json();
    if (!res.ok) throw new Error(cfg.error || cfg.errorMessage || `HTTP ${res.status}`);
  } catch (e) {
    throw Object.assign(new Error(`설정을 불러오지 못했습니다: ${e.message}`), { code: 'config' });
  }
  const app = A.initializeApp(cfg.firebase, name);
  const auth = Au.getAuth(app);
  const db = F.getFirestore(app);
  // 로컬 테스트 서버만 emulators 값을 준다. 실제 배포의 /api/config에는 없다.
  if (cfg.emulators) {
    Au.connectAuthEmulator(auth, `http://${cfg.emulators.auth}`, { disableWarnings: true });
    const [host, port] = cfg.emulators.firestore.split(':');
    F.connectFirestoreEmulator(db, host, Number(port));
  }
  return { app, auth, db, cfg };
}
