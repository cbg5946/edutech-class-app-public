// 교사 홈 바로가기: 앱 아이콘 격자. 목록 계산(순수 함수), 저장(userPrefs/{교사 uid}.shortcuts), 편집 화면.
// 개별 키트(타이머 등)는 넣지 않고 "키트" 하나로 묶는다. 키트 즐겨찾기는 키트 모음에서 편집한다.
import { iconEl } from './icons.js';
import { h } from './ui.js';
import { enableDrag } from './favorites.js';

export const MAX_SHORTCUTS = 24;

/** 고를 수 있는 바로가기 전체. 순서는 "추가할 수 있는 목록"에 보이는 순서(교사 메뉴의 매일·평가·관리와 같다). */
export const CATALOG = [
  { id: 'attendance', name: '출결', icon: 'clipboard', href: '#/attendance' },
  { id: 'diary', name: '알림장', icon: 'bag', href: '#/diary' },
  { id: 'notices', name: '공지사항', icon: 'notice', href: '#/notices' },
  { id: 'notes', name: '누가기록', icon: 'note', href: '#/notes' },
  { id: 'schedule', name: '일정', icon: 'calendar', href: '#/schedule' },
  { id: 'kits', name: '키트', icon: 'toolbox', href: '#/kits' },
  { id: 'links', name: '링크', icon: 'link', href: '#/links' },
  { id: 'ws', name: '학습지', icon: 'doc', href: '#/ws' },
  { id: 'exam', name: '단원평가', icon: 'target', href: '#/exam' },
  { id: 'criteria', name: '성취기준', icon: 'book', href: '#/criteria' },
  { id: 'survey', name: '교우 관계', icon: 'people', href: '#/survey' },
  { id: 'meal', name: '급식', icon: 'meal', href: '#/meal' },
  { id: 'photos', name: '사진첩', icon: 'camera', href: '#/photos' },
  { id: 'roster', name: '학생 명단', icon: 'users', href: '#/roster' },
  { id: 'settings', name: '설정·백업', icon: 'gear', href: '#/settings' },
  { id: 'term-end', name: '학기 말 정리', icon: 'broom', href: '#/term-end' },
];
export const DEFAULTS = ['attendance', 'diary', 'notices', 'notes', 'schedule', 'meal', 'kits', 'links', 'ws', 'roster', 'settings'];

const byId = (id) => CATALOG.find((c) => c.id === id);

// 나중에 생긴 바로가기(급식): 전에 저장해 둔 목록에도 넣어 준다. 교사가 빼고 저장하면 '-meal'을 함께 적어 다시 넣지 않는다.
const ADDED = ['meal'];
const clean = (list) => [...new Set(list)].filter((id) => byId(id)).slice(0, MAX_SHORTCUTS);
/** 저장된 목록에서 모르는 id·중복을 빼고 상한을 지킨다. 저장된 적이 없으면(null) 기본 목록. */
export function resolveShortcuts(saved) {
  if (!Array.isArray(saved)) return [...DEFAULTS];
  return clean([...saved, ...ADDED.filter((id) => !saved.includes(`-${id}`))]);
}
/** 저장할 모양: 뺀 '나중에 생긴 항목'은 표시를 남긴다(userPrefs.shortcuts 상한 24 안에서) */
export function storedShortcuts(list) {
  const kept = clean(list);
  const off = ADDED.filter((id) => !kept.includes(id)).map((id) => `-${id}`);
  return [...kept.slice(0, MAX_SHORTCUTS - off.length), ...off];
}
/** 목록에 아직 없는 항목(추가 후보) */
export const addable = (list) => CATALOG.filter((c) => !list.includes(c.id));
export const itemOf = byId;

// ----- 저장 -----
const localKey = (uid) => `homeShortcuts:${uid}`;
function readLocal(uid) {
  try { const v = JSON.parse(localStorage.getItem(localKey(uid)) || 'null'); return Array.isArray(v) ? v : null; } catch { return null; }
}

/** 저장 사본을 먼저 돌려주고(onUpdate), Firestore 값이 오면 다시 onUpdate. */
export async function loadShortcuts(ctx, onUpdate) {
  const uid = ctx.user.uid;
  onUpdate(resolveShortcuts(readLocal(uid)));
  const snap = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'userPrefs', uid));
  const raw = snap.data()?.shortcuts;
  if (Array.isArray(raw)) localStorage.setItem(localKey(uid), JSON.stringify(raw)); else localStorage.removeItem(localKey(uid));
  const list = resolveShortcuts(raw);
  onUpdate(list);
  return list;
}

export async function saveShortcuts(ctx, list) {
  const uid = ctx.user.uid;
  const stored = storedShortcuts(list);
  localStorage.setItem(localKey(uid), JSON.stringify(stored));
  // 같은 문서에 있는 키트 즐겨찾기(favorites)를 지우지 않도록 합쳐서 저장한다
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'userPrefs', uid), { shortcuts: stored, updatedAt: ctx.F.serverTimestamp() }, { merge: true });
  return resolveShortcuts(stored);
}

// ----- 화면 -----
/** 홈에 놓는 앱 아이콘 격자(누르면 이동) */
export function shortcutGrid(list) {
  return h('nav', { class: 'app-grid', 'aria-label': '바로가기' },
    ...list.map((id) => { const c = byId(id); return h('a', { class: 'app', href: c.href, 'data-sc': id },
      h('span', { class: 'app-icon' }, iconEl(c.icon, 30)), h('span', { class: 'app-name' }, c.name)); }));
}

/** 설정 화면의 편집 카드: 끌기·✕, 아래에서 추가, 저장. */
export function shortcutEditorCard(ctx) {
  let saved = resolveShortcuts(null);
  let draft = null;
  let stopDrag = null;
  const grid = h('div', { class: 'app-grid editing', id: 'sc-edit' });
  const pool = h('div', { class: 'sc-pool' });
  const saveBtn = h('button', { type: 'button', class: 'btn primary', id: 'sc-save', onclick: save }, '저장');
  const resetBtn = h('button', { type: 'button', class: 'btn ghost', id: 'sc-reset', onclick: () => { draft = [...DEFAULTS]; draw(); } }, '기본으로');
  const cur = () => draft ?? saved;

  function draw() {
    stopDrag?.();
    const list = cur();
    grid.replaceChildren(...list.map((id, i) => { const c = byId(id);
      return h('div', { class: 'app', 'data-id': id },
        h('span', { class: 'app-icon' }, iconEl(c.icon, 30)), h('span', { class: 'app-name' }, c.name),
        h('div', { class: 'fav-tools' },
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${c.name} 빼기`, onclick: () => { draft = list.filter((x) => x !== id); draw(); } }, '✕'),));
    }));
    stopDrag = enableDrag(grid, (order) => { draft = order; draw(); });
    const rest = addable(list);
    pool.replaceChildren(...(rest.length ? rest.map((c) => h('button', { type: 'button', class: 'btn small', 'data-add': c.id,
      onclick: () => { draft = [...list, c.id]; draw(); } }, `＋ ${c.name}`)) : [h('span', { class: 'muted small' }, '더 추가할 항목이 없습니다.')]));
    saveBtn.disabled = !draft;
  }
  async function save() {
    try { saved = await saveShortcuts(ctx, draft); draft = null; ctx.toast('바로가기를 저장했습니다.'); draw(); }
    catch (e) { ctx.reportError(e, '바로가기 저장'); }
  }

  loadShortcuts(ctx, (l) => { saved = l; if (!draft) draw(); }).catch((e) => ctx.reportError(e, '바로가기 불러오기'));
  draw();
  return h('section', { class: 'card' }, h('h2', {}, '홈 바로가기'),
    h('p', { class: 'muted small' }, '메인 화면의 앱 아이콘입니다. 아이콘을 끌어서 위치를 옮길 수 있습니다(터치는 길게 누른 뒤 끕니다). ✕로 빼고, 아래 ＋로 추가한 뒤 저장하세요. 자주 쓰는 키트는 "키트" 안(키트 모음)에서 따로 고릅니다.'),
    grid, h('p', { class: 'small' }, '추가할 수 있는 항목'), pool,
    h('div', { class: 'row' }, resetBtn, saveBtn));
}
