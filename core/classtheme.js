// 학급 색 테마(저학년용). 교사가 설정에서 고르면(settings/app.palette) 학생 화면에 적용된다.
// 낮·밤 모드(core/theme.js)와 따로 움직인다: 색 테마를 고른 채로 밤 모드도 쓸 수 있다.
// 색 값은 styles/design.css 맨 끝 "학급 색 테마" 블록. 처음 그리기 전의 적용은 core/themeboot.js가 한다(저장값 localStorage 'palette').
import { h } from './ui.js';
import { iconEl } from './icons.js';

export const PALETTES = [
  { id: 'sun', name: '햇살 노랑', sub: '노랑 바탕에 파랑 버튼', swatch: ['#fffbea', '#1f6fb8', '#ffc107'] },
  { id: 'candy', name: '사탕 분홍', sub: '연분홍 바탕에 민트 포인트', swatch: ['#fff5f8', '#c2397a', '#5fd1b0'] },
  { id: 'forest', name: '숲속 친구', sub: '연두 바탕에 주황 포인트', swatch: ['#f4fbe8', '#267a34', '#ff9a3c'] },
  { id: 'rainbow', name: '무지개', sub: '하늘색 바탕, 아이콘마다 다른 색', swatch: ['#eef8ff', '#1b6fd1', '#ff7f6e'] },
];
const KEY = 'palette';
const MINE = 'palette:';   // 학생이 직접 고른 값: 'palette:<학생 번호 id>' = 색 이름 | 'none'(기본 색). 한 기기를 여럿이 써도 학생마다 따로 기억한다.

/** 저장값 검사: 모르는 값은 '' (기본 올리브·살구) */
export const normalizePalette = (v) => (PALETTES.some((p) => p.id === v) ? v : '');

/** 학생이 직접 고른 값이 있으면 그것이, 없으면(null) 선생님이 정한 학급 색이 쓰인다. 'none'은 "기본 색을 고름" */
export const effectivePalette = (mine, classPalette) => (mine == null ? normalizePalette(classPalette) : normalizePalette(mine));
export function getMine(sid) {
  try { const v = localStorage.getItem(MINE + sid); return v === 'none' || normalizePalette(v) ? v : null; } catch { return null; }
}
function setMine(sid, v) {
  try { if (v == null) localStorage.removeItem(MINE + sid); else localStorage.setItem(MINE + sid, v); } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
}

/** 화면에 적용하고 이 기기에 기억한다(다음에 열 때 깜빡이지 않게). 빈 값이면 기본으로 되돌린다. */
export function applyPalette(id) {
  const p = normalizePalette(id);
  const root = document.documentElement;
  if (p) root.setAttribute('data-palette', p); else root.removeAttribute('data-palette');
  try { if (p) localStorage.setItem(KEY, p); else localStorage.removeItem(KEY); } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
  return p;
}

/** 설정 화면 카드(교사). 고르면 바로 저장한다. 학생 화면에만 적용되고, 교사 화면은 그대로다. */
export function paletteSettingsCard(ctx, saved) {
  let cur = normalizePalette(saved);
  const group = h('div', { class: 'palette-grid', role: 'radiogroup', 'aria-label': '학급 색 테마' });
  async function pick(id) {
    try {
      await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { palette: id }, { merge: true });
      cur = id; draw();
      ctx.toast(id ? '학생 화면에 색 테마를 적용합니다.' : '기본 색으로 돌렸습니다.');
    } catch (e) { ctx.reportError(e, '색 테마 저장'); }
  }
  const choice = (id, name, sub, swatch) => h('button', { type: 'button', class: `palette-opt${cur === id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(cur === id), 'data-palette-choice': id || 'none', onclick: () => pick(id) },
    h('span', { class: 'palette-sw', 'aria-hidden': 'true' }, ...swatch.map((c) => h('i', { style: `background:${c}` }))),
    h('span', { class: 'palette-txt' }, h('b', {}, name), h('span', { class: 'small muted' }, sub)));
  const draw = () => group.replaceChildren(
    choice('', '기본', '올리브·살구(지금 쓰는 색)', ['#f3eee2', '#4b5a2c', '#f0a46b']),
    ...PALETTES.map((p) => choice(p.id, p.name, p.sub, p.swatch)));
  draw();
  return h('section', { class: 'card', id: 'set-palette' }, h('h2', {}, '학생 화면 색 테마'),
    h('p', { class: 'muted small' }, '저학년 학생에게 맞는 밝고 둥근 색 테마입니다. 고르면 학생이 로그인한 화면에 적용됩니다. 교사 화면과 학부모 화면은 바뀌지 않고, 학생의 낮·밤 모드는 그대로 따로 고를 수 있습니다.'),
    group);
}

/** 학생·학부모 아닌 학생 설정 카드: 글을 몰라도 고르도록 색 미리보기를 크게 보인다. classPalette = 선생님이 정한 학급 색 */
export function studentPaletteCard(ctx, classPalette) {
  const cls = normalizePalette(classPalette);
  const group = h('div', { class: 'palette-kid', role: 'radiogroup', 'aria-label': '내 색깔' });
  const pick = (v) => { setMine(ctx.sid, v); applyPalette(effectivePalette(v, cls)); draw(); ctx.toast?.('색을 바꿨어요.'); };
  const tile = (v, name, sw, on) => h('button', { type: 'button', class: `palette-kid-opt${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), 'data-palette-choice': v == null ? 'class' : v, onclick: () => pick(v) },
    h('span', { class: 'palette-kid-pv', style: `background:${sw[0]}`, 'aria-hidden': 'true' },
      h('i', { style: `background:${sw[1]}` }), h('b', { style: `background:${sw[2]}` }), h('b', { style: `background:${sw[1]};opacity:.35` })),
    h('span', { class: 'palette-kid-name' }, on ? iconEl('check', 18) : null, name));
  const draw = () => {
    const mine = getMine(ctx.sid);
    const classSw = (PALETTES.find((p) => p.id === cls) || { swatch: ['#f3eee2', '#4b5a2c', '#f0a46b'] }).swatch;
    group.replaceChildren(
      tile(null, '우리 반 색', classSw, mine == null),
      tile('none', '기본', ['#f3eee2', '#4b5a2c', '#f0a46b'], mine === 'none'),
      ...PALETTES.map((p) => tile(p.id, p.name, p.swatch, mine === p.id)));
  };
  draw();
  return h('section', { class: 'card', id: 'my-palette' }, h('h2', {}, '내 색깔'),
    h('p', { class: 'muted small' }, '마음에 드는 색을 눌러 보세요. 내가 고른 색은 나만 보이고, 다음에 들어와도 기억해요.'), group);
}
