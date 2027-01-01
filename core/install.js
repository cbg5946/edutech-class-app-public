// 휴대폰 홈 화면에 앱 설치(PWA). STAGE11.md.
// 안드로이드(Chrome·Edge·삼성 인터넷)·PC: 브라우저의 설치 창(beforeinstallprompt)을 "앱 설치" 버튼으로 띄운다.
// 아이폰·아이패드: 설치 창이 없어서 Safari 공유(□↑) → "홈 화면에 추가" 순서를 보여 준다.
// 아이폰은 홈 화면에 추가한 앱에서만 웹 푸시 알림을 받을 수 있다(iOS 16.4 이상).
import { h, kids } from './ui.js';

let deferred = null;                 // 브라우저가 준 설치 창(한 번만 쓸 수 있다)
const listeners = new Set();
const HIDE_KEY = 'installCardHidden';

/** 앱 시작 때 한 번: 설치 창 이벤트를 잡아 둔다(늦게 붙이면 놓친다) */
export function captureInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
}

export const isStandaloneNow = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);

/**
 * 설치 방법 고르기(순수 함수).
 * installed: 이미 앱으로 열림 / prompt: 설치 버튼 / ios-safari: 공유 → 홈 화면에 추가 /
 * ios-other: 아이폰의 다른 브라우저(공유 메뉴에서 추가, 안 보이면 Safari) / samsung·android: 메뉴에서 설치 / desktop: 주소창 설치 아이콘
 */
export function installMode(ua, { standalone = false, hasPrompt = false } = {}) {
  if (standalone) return 'installed';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua));
  if (ios) return /CriOS|EdgiOS|FxiOS|Whale|KAKAOTALK|NAVER|Instagram|FBAN|Line\//.test(ua) ? 'ios-other' : 'ios-safari';
  if (hasPrompt) return 'prompt';
  if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|Line\//.test(ua)) return 'inapp';
  if (/SamsungBrowser/.test(ua)) return 'samsung';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

/** 화면에 보일 안내 글 */
export function installSteps(mode) {
  return {
    'ios-safari': ['아래(아이패드는 위) 가운데의 공유 버튼(□↑)을 누릅니다.', '목록을 올려 "홈 화면에 추가"를 누르고, 오른쪽 위 "추가"를 누릅니다.', '홈 화면에 생긴 "우리 반" 아이콘으로 열고 다시 로그인합니다. 알림은 이 아이콘으로 연 앱에서만 켤 수 있습니다.'],
    'ios-other': ['공유 버튼(□↑) → "홈 화면에 추가"를 누릅니다. 메뉴에 없으면 이 주소를 Safari로 열어서 추가하세요.', '홈 화면의 "우리 반" 아이콘으로 열고 다시 로그인합니다.'],
    inapp: ['카카오톡·네이버 등 앱 안의 브라우저에서는 설치할 수 없습니다.', '오른쪽 위(또는 아래) 메뉴의 "다른 브라우저로 열기"(Chrome·삼성 인터넷)를 누른 뒤 설치하세요.'],
    samsung: ['아래 메뉴(☰) → "현재 페이지 추가" → "홈 화면"을 누릅니다.', '홈 화면의 "우리 반" 아이콘으로 엽니다.'],
    android: ['오른쪽 위 메뉴(⋮) → "앱 설치" 또는 "홈 화면에 추가"를 누릅니다.', '홈 화면의 "우리 반" 아이콘으로 엽니다.'],
    desktop: ['주소창 오른쪽의 설치 아이콘(⊕ 또는 화면 모양)을 누르거나, 메뉴 → "앱" → "이 사이트를 앱으로 설치"를 누릅니다.'],
  }[mode] || [];
}

/**
 * 설치 안내 카드. 이미 앱으로 열었거나 "다음에"로 닫았으면 null.
 * force: 닫아 둔 것도 다시 보여 준다(학부모 화면의 "📱 앱 설치 방법" 버튼).
 */
export function installCard(ctx, { force = false, compact = false, mobileOnly = false } = {}) {
  if (isStandaloneNow()) return null;
  if (mobileOnly && installMode(navigator.userAgent) === 'desktop') return null;
  if (!force && localStorage.getItem(HIDE_KEY)) return null;
  const card = h('section', { class: `card install-card${compact ? ' compact' : ''}`, id: 'install-card' });
  const draw = () => {
    const mode = installMode(navigator.userAgent, { standalone: isStandaloneNow(), hasPrompt: !!deferred });
    if (mode === 'installed') { card.remove(); return; }
    const install = mode === 'prompt' ? h('button', { type: 'button', class: 'btn primary', id: 'install-btn', onclick: async () => {
      const ev = deferred; deferred = null;
      if (!ev) return draw();
      ev.prompt();
      const { outcome } = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
      ctx?.toast?.(outcome === 'accepted' ? '설치했습니다. 홈 화면의 "우리 반" 아이콘으로 열어 주세요.' : '설치를 취소했습니다. 나중에 다시 누를 수 있습니다.', { ms: 5000 });
      draw();
    } }, '앱 설치') : null;
    const open = force || mode === 'prompt' || !!card.querySelector('details')?.open;   // 긴 설명은 접어 두고, 바로 누를 설치 버튼이 있을 때만 펼친다
    card.replaceChildren(h('details', { open }, ...kids(
      h('summary', {}, h('h2', {}, '휴대폰에 앱으로 설치')),
      h('p', { class: 'small' }, '홈 화면에 설치하면 앱처럼 바로 열리고, 화면을 보고 있지 않아도 새 공지 알림을 받을 수 있습니다.', mode.startsWith('ios') ? ' 아이폰은 설치한 앱에서만 알림을 켤 수 있습니다.' : ''),
      install,
      mode !== 'prompt' ? h('ol', { class: 'small install-steps' }, installSteps(mode).map((t) => h('li', {}, t))) : null,
    )), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small ghost', id: 'install-later', onclick: () => { localStorage.setItem(HIDE_KEY, '1'); card.remove(); } }, '다음에')));
  };
  listeners.add(draw);
  draw();
  return card;
}
