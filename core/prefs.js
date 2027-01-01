// 학생·학부모 "설정" #/prefs: 내 정보, 화면 설정(글자 크기·화면 모드), 로그아웃. 화면 설정은 이 기기에만 저장되고 학급 데이터는 건드리지 않는다.
import { h, kids, setTitle } from './ui.js';
import { foldCard } from './fold.js';
import { themeSettingsCard } from './theme.js';
import { fontSettingsCard } from './fontsize.js';
import { studentPaletteCard } from './classtheme.js';
import { iconColsCard } from './iconcols.js';
import { parentNumber } from './parent.js';
import { installCard } from './install.js';

export function prefsPage(el, _p, ctx) {
  setTitle('설정');
  const parent = ctx.role === 'parent';
  const num = parentNumber(ctx.sid);   // 실명은 저장하지 않으므로 번호만 보인다
  const install = parent ? installCard(ctx, { force: true, mobileOnly: true }) : null;   // 홈에서 "다음에"로 닫은 뒤에도 여기서 다시 본다(휴대폰만)
  el.append(...kids(
    foldCard(h('section', { class: 'card', id: 'my-info' }, h('h2', {}, '내 정보'),
      h('dl', { class: 'info-list' },
        h('dt', {}, '구분'), h('dd', {}, parent ? `${ctx.rel || '학부모'}(보호자)` : '학생'),
        h('dt', {}, '번호'), h('dd', {}, num ? `${num}번` : '-'))), { key: 'pf-info', open: true }),
    foldCard(fontSettingsCard(), { key: 'pf-font', open: true }), foldCard(themeSettingsCard(), { key: 'pf-theme', open: true }),
    parent ? null : foldCard(studentPaletteCard(ctx, ctx.classPalette), { key: 'pf-palette', open: true }),
    foldCard(iconColsCard(), { key: 'pf-iconcols', open: true }),
    install,
    foldCard(h('section', { class: 'card', id: 'my-privacy' }, h('h2', {}, '개인정보'),
      h('p', { class: 'muted small' }, parent ? '앱이 자녀 정보를 어떻게 쓰는지 보고 동의합니다.' : '앱이 내 정보를 어떻게 쓰는지 쉽게 알려 줍니다.'),
      h('a', { class: 'btn', href: '#/privacy', id: 'prefs-privacy' }, '개인정보 처리방침')), { key: 'pf-privacy', open: true }),
    foldCard(h('section', { class: 'card', id: 'my-logout' }, h('h2', {}, '로그아웃'),
      h('p', { class: 'muted small' }, '공용 기기라면 다 쓴 뒤 로그아웃해 주세요.'),
      h('button', { type: 'button', class: 'btn', id: 'prefs-logout', onclick: () => ctx.signOut?.() }, '로그아웃')), { key: 'pf-logout', open: true })));
}
