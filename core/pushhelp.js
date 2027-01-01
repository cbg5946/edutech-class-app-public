// 알림 권한 허용 안내(브라우저·기기별). 순수 함수라 단위 테스트에서 바로 부른다. STAGE10.md.
/** 브라우저 이름(안내용). Edge·웨일·삼성 인터넷은 UA에 Chrome도 들어 있어 먼저 본다 */
export function browserOf(ua = navigator.userAgent) {
  if (/Edg(A|iOS)?\//.test(ua)) return 'edge';
  if (/Whale\//.test(ua)) return 'whale';
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/Firefox\/|FxiOS/.test(ua)) return 'firefox';
  if (/Chrome\/|CriOS/.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}
export const isWindows = (ua = navigator.userAgent) => /Windows/.test(ua);
export const isMobile = (ua = navigator.userAgent) => /Android|iPhone|iPad|iPod|Mobile/.test(ua);

/**
 * 알림 허용 방법. 웹페이지에서 브라우저 설정 화면(edge:// 등)을 직접 열 수는 없어서
 * settings: 주소창에 붙여 넣으면 이 사이트의 권한 화면이 바로 열리는 주소(복사 버튼용), os: Windows 알림 설정 바로가기(ms-settings:, 브라우저가 열지 물어본다)
 */
export function permissionHelp(ua = navigator.userAgent, origin = location.origin) {
  const host = origin.replace(/^https?:\/\//, '');
  const site = (scheme) => `${scheme}://settings/content/siteDetails?site=${encodeURIComponent(origin)}`;
  const b = browserOf(ua);
  const mobile = isMobile(ua);
  const lock = '주소창 왼쪽의 자물쇠 또는 설정(☰) 아이콘을 누릅니다.';
  const desk = {
    edge: { name: 'Microsoft Edge', settings: site('edge'), steps: [lock, '"이 사이트에 대한 권한" → "알림"을 "허용"으로 바꿉니다.', '주소창 오른쪽에 줄 그어진 종 모양이 보이면 눌러서 "허용"을 고르셔도 됩니다.', '이 화면을 새로 고침한 뒤 "알림 켜기"를 다시 누릅니다.'] },
    chrome: { name: 'Chrome', settings: site('chrome'), steps: [lock, '"사이트 설정" 또는 "권한"에서 "알림"을 "허용"으로 바꿉니다.', '이 화면을 새로 고침한 뒤 "알림 켜기"를 다시 누릅니다.'] },
    whale: { name: '웨일', settings: site('whale'), steps: [lock, '"알림"을 "허용"으로 바꿉니다.', '이 화면을 새로 고침한 뒤 "알림 켜기"를 다시 누릅니다.'] },
    firefox: { name: 'Firefox', settings: 'about:preferences#privacy', steps: [lock, '"알림 보내기" 옆의 ✕(차단)를 눌러 지웁니다.', '이 화면을 새로 고침한 뒤 "알림 켜기"를 누르고, 뜨는 창에서 "허용"을 고릅니다.'] },
    safari: { name: 'Safari', settings: '', steps: ['메뉴 막대의 Safari → 설정(환경설정) → "웹사이트" → "알림"을 엽니다.', `${host}을(를) "허용"으로 바꿉니다.`, '이 화면을 새로 고침한 뒤 "알림 켜기"를 다시 누릅니다.'] },
  };
  const phone = {
    samsung: { name: '삼성 인터넷', steps: ['오른쪽 아래 메뉴(☰) → 설정 → "사이트 및 다운로드" → "알림"을 엽니다.', `${host}을(를) 찾아 허용합니다.`, '휴대폰 설정 → 애플리케이션 → 삼성 인터넷 → 알림이 켜져 있는지도 확인합니다.'] },
    chrome: { name: 'Chrome(휴대폰)', steps: ['주소창 왼쪽 아이콘 → "권한" → "알림"을 켭니다.', '안 보이면 Chrome 메뉴(⋮) → 설정 → 사이트 설정 → 알림에서 이 사이트를 허용합니다.', '휴대폰 설정 → 애플리케이션 → Chrome → 알림이 켜져 있는지도 확인합니다.'] },
    edge: { name: 'Edge(휴대폰)', steps: ['아래 메뉴(☰) → 설정 → "개인 정보 및 보안" → "사이트 권한" → "알림"을 엽니다.', `${host}을(를) 허용합니다.`, '휴대폰 설정에서 Edge 앱의 알림이 켜져 있는지도 확인합니다.'] },
    safari: { name: '아이폰', steps: ['아이폰 설정 → 알림 → 홈 화면에 추가한 이 앱 이름을 찾아 "알림 허용"을 켭니다.', '목록에 없으면 홈 화면 아이콘으로 앱을 열고 "알림 켜기"를 다시 누릅니다.'] },
  };
  const pick = mobile ? (phone[b] || phone.chrome) : (desk[b] || desk.chrome);
  const out = { browser: b, name: pick.name, steps: pick.steps, settings: mobile ? '' : (pick.settings || '') };
  if (!mobile && isWindows(ua)) out.os = { url: 'ms-settings:notifications', label: 'Windows 알림 설정 열기', note: `브라우저에서 허용해도 Windows 알림이 꺼져 있으면 알림이 뜨지 않습니다. Windows 설정 → 시스템 → 알림에서 "알림"과 ${pick.name} 항목을 켜 주세요.` };
  return out;
}

/**
 * 알림 등록(구독) 오류를 한국어 안내로. 브라우저 원문(영어)은 끝에 괄호로 남긴다.
 * code: 'push/blocked'이면 허용 방법 상자를 함께 연다.
 * - "Registration failed - permission denied": 알림 권한은 허용인데 브라우저가 푸시 구독을 막음.
 *   대부분 InPrivate·시크릿 창(푸시를 지원하지 않음), 그 밖에 사이트 알림 차단·관리 PC 정책.
 * - "push service error": 브라우저 푸시 서버에 닿지 못함(관리 PC 정책·방화벽·VPN 등).
 * - "no active Service Worker": 처음 한 번 생기는 타이밍 문제(다시 누르면 됨).
 */
export function friendlyPushError(err) {
  const raw = String(err?.message || err || '');
  const tail = raw ? ` (브라우저 메시지: ${raw})` : '';
  if (/permission denied|permission-blocked|notifications\.permission/i.test(raw) || err?.code === 'messaging/permission-blocked') {
    return { code: 'push/blocked', message: `이 창에서는 알림을 켤 수 없습니다. InPrivate(시크릿) 창이면 일반 창에서 다시 열어 주세요. 일반 창이라면 아래 "허용 방법"대로 이 사이트 알림이 "허용"인지 확인하고, 학교·회사에서 관리하는 PC는 관리 정책으로 막혀 있을 수 있습니다.${tail}` };
  }
  if (/push service error|push service not available|network/i.test(raw)) {
    return { code: 'push/service', message: `브라우저 알림 서버에 연결하지 못했습니다. 인터넷 연결·VPN을 확인하고 잠시 뒤 다시 눌러 주세요. 학교·회사 관리 PC는 정책으로 막혀 있을 수 있습니다.${tail}` };
  }
  if (/no active service worker|service worker/i.test(raw)) {
    return { code: 'push/sw', message: `알림 준비가 덜 끝났습니다. 잠시 뒤 "알림 켜기"를 한 번 더 눌러 주세요.${tail}` };
  }
  return { code: 'push/unknown', message: `알림을 켜지 못했습니다. 화면을 새로 고침한 뒤 다시 눌러 주세요.${tail}` };
}
