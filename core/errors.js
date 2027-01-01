// 오류 표시 + "오류 복사". 복사 내용에는 이메일·uid·토큰을 넣지 않는다.
// 위쪽 함수들은 화면과 무관한 순수 함수라 tests/unit.test.mjs에서 시험한다.

const MAX_LOG = 20;
const log = [];
const secrets = new Set();   // 지워야 할 값(uid 등)
let info = { version: 'dev', role: null };

export function track(line) {
  log.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
  if (log.length > MAX_LOG) log.shift();
}
export function addSecrets(values) {
  for (const v of values) if (v && String(v).length >= 2) secrets.add(String(v));
}
export function setInfo(next) { info = { ...info, ...next }; }

/** 이메일, JWT·긴 토큰, 알려진 비밀 값을 가린다. */
export function scrub(text, extra = []) {
  let out = String(text ?? '');
  out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[이메일]');
  out = out.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[토큰]');
  out = out.replace(/\b[A-Za-z0-9_-]{28,}\b/g, '[ID]');
  const all = [...secrets, ...extra].sort((a, b) => b.length - a.length);
  for (const s of all) out = out.split(s).join('[가림]');
  return out;
}

/** 인터넷이 끊겨서 생긴 오류인가(끊긴 채 화면을 열어 불러오지 못한 경우 포함) */
export function isOfflineError(err) {
  const code = err?.code || '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return code === 'unavailable' || code === 'auth/network-request-failed' || code === 'firestore/unavailable'
    || /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED|client is offline/i.test(String(err?.message || err));
}

// 끊김 오류 막대의 "다시 시도"가 부를 함수(라우터가 지금 화면을 다시 그리는 함수를 넣는다)
let retryFn = null;
export const setRetry = (f) => { retryFn = f; };

/** 사용자에게 보일 짧은 문구 */
export function friendlyMessage(err) {
  const code = err?.code || '';
  if (isOfflineError(err)) return '인터넷이 끊겨 불러오지 못했어요. 연결을 확인한 뒤 "다시 시도"를 눌러 주세요.';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') return '권한이 없습니다. 교사 계정으로 로그인했는지 확인하세요.';
  if (code === 'unavailable' || code === 'auth/network-request-failed') return '인터넷 연결을 확인하세요.';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '로그인 창이 닫혔습니다.';
  if (code === 'auth/popup-blocked') return '팝업이 차단되었습니다. 주소창 오른쪽에서 팝업을 허용하세요.';
  if (code === 'auth/unauthorized-domain') return '이 주소가 Firebase 승인된 도메인에 없습니다(처음 설정 탭 또는 설치 안내서 4번).';
  if (code === 'config') return err.message;
  return '문제가 생겼습니다. "오류 복사"를 눌러 내용을 전달해 주세요.';
}

/** "오류 복사"로 복사되는 글. */
export function buildReport(err, { where = '', now = new Date(), ua = '', route = '' } = {}) {
  const lines = [
    '[오류 보고]',
    `시각: ${now.toISOString()}`,
    `버전: ${info.version}`,
    `화면: ${route}`,
    `역할: ${info.role || '없음'}`,
    `브라우저: ${ua}`,
    `위치: ${where}`,
    `오류: ${err?.code ? `[${err.code}] ` : ''}${err?.message || String(err)}`,
    `스택:\n${(err?.stack || '').split('\n').slice(0, 8).join('\n')}`,
    `직전 동작:\n${log.join('\n') || '(없음)'}`,
  ];
  return scrub(lines.join('\n'));
}

// ----- 화면 -----
let lastReport = '';
/** 가장 최근 오류 내용(없으면 빈 글). 신고 탭이 붙인다. */
export const lastErrorReport = () => lastReport;

export function reportError(err, where = '') {
  console.error(where, err);
  track(`오류: ${where} ${err?.code || ''}`);
  lastReport = buildReport(err, { where, ua: navigator.userAgent, route: location.hash });
  const bar = document.getElementById('errorbar');
  if (!bar) return;
  bar.replaceChildren();
  const msg = document.createElement('span');
  msg.textContent = friendlyMessage(err);
  const offline = isOfflineError(err);
  // 끊김은 개발자에게 전달할 오류가 아니다: 쉬운 안내와 다시 시도만 보인다
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn small';
  retry.textContent = '다시 시도';
  retry.onclick = () => { bar.hidden = true; if (retryFn) retryFn(); else location.reload(); };
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn small';
  copy.textContent = '오류 복사';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(lastReport);
      copy.textContent = '복사됨';
    } catch {
      (await import('./ask.js')).askText('아래 내용을 복사하세요', { value: lastReport });
    }
  };
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn small ghost';
  close.textContent = '닫기';
  close.onclick = () => { bar.hidden = true; };
  bar.append(...(offline ? [msg, retry, close] : [msg, copy, close]));
  bar.hidden = false;
}

export function installGlobalHandlers() {
  window.addEventListener('error', (e) => reportError(e.error || e.message, '화면'));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, '비동기'));
}
