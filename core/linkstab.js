// 링크 탭 #/links: 링크 모음 하나만 있는 화면. 예전 '탭' 기능은 없앴고, 그때 만든 링크는 처음 열 때 하나로 합쳐 온다.
// 저장: features/links/tabs/links(링크 목록) + tabs/links(학생에게 보이기 여부만 roles로 쥔다. firestore.rules는 그대로).
import { h, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { track } from './errors.js';
import { linksFeature, mergeLinkSets } from '../features/pages/links.js';

export const LINKS_ID = 'links';
export const isPublic = (tab) => (tab?.roles || []).includes('student');
export const rolesFor = (pub) => (pub ? ['teacher', 'student'] : ['teacher']);

const tabRef = (ctx) => ctx.F.doc(ctx.db, 'tabs', LINKS_ID);
const dataRef = (ctx) => ctx.F.doc(ctx.db, 'features', 'links', 'tabs', LINKS_ID);

/**
 * 교사가 처음 열 때 한 번: 예전 탭들의 링크를 순서대로 합쳐 새 자리에 복사한다. 예전 데이터는 지우지 않는다.
 * tabs/links 문서가 있으면 이미 끝난 것이다.
 */
export async function ensureLinksTab(ctx) {
  const F = ctx.F;
  const snap = await F.getDoc(tabRef(ctx));
  if (snap.exists()) return { id: LINKS_ID, ...snap.data() };
  const mine = await F.getDoc(dataRef(ctx));
  if (!mine.exists()) {
    const old = await F.getDocs(F.query(F.collection(ctx.db, 'tabs'), F.orderBy('order')));
    const sets = [];
    let view = 'title';
    for (const t of old.docs) {
      if (!(t.data().features || []).includes('links')) continue;
      const d = await F.getDoc(F.doc(ctx.db, 'features', 'links', 'tabs', t.id));
      if (!d.exists()) continue;
      if (!sets.length && d.data().view === 'thumb') view = 'thumb';
      sets.push(d.data().items);
    }
    const items = mergeLinkSets(sets);
    if (items.length) await F.setDoc(dataRef(ctx), { items, view, updatedAt: F.serverTimestamp() });
  }
  const tab = { name: '링크', icon: 'link', order: 1, features: ['links'], roles: ['teacher'] };
  await F.setDoc(tabRef(ctx), { ...tab, updatedAt: F.serverTimestamp() });
  return { id: LINKS_ID, ...tab };
}

/** 학생에게 링크 탭이 보이는지 지켜본다(보이면 true). 선생님이 끄면 바로 false. 돌려주는 함수로 해제. */
export function watchLinksPublic(ctx, cb) {
  return ctx.F.onSnapshot(tabRef(ctx), (s) => cb(s.exists() && isPublic(s.data())), () => cb(false));
}

function publicSwitch(ctx, tab, onChange) {
  const on = isPublic(tab);
  return h('button', { type: 'button', role: 'switch', class: `btn small public-switch${on ? ' on' : ''}`, 'aria-checked': String(on),
    'aria-label': '링크 학생에게 보이기', title: on ? '학생에게 보이는 링크입니다' : '선생님만 보는 링크입니다',
    onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await ctx.F.updateDoc(tabRef(ctx), { roles: rolesFor(!on), updatedAt: ctx.F.serverTimestamp() });
        track(`링크 공개 ${!on ? '켬' : '끔'}`);
        ctx.toast(!on ? '링크를 학생에게 보입니다.' : '링크를 학생에게서 숨겼습니다.');
        onChange({ ...tab, roles: rolesFor(!on) });
      } catch (err) { ctx.reportError(err, '링크 공개 바꾸기'); btn.disabled = false; }
    } }, on ? '학생에게 보임' : '선생님만');
}

export function linksPage(el, _p, ctx) {
  setTitle('링크');
  let off = () => {};
  let dead = false;
  const head = h('div', { class: 'section-head' }, h('h2', {}, h('span', { 'aria-hidden': 'true' }, iconEl('link', 24)), ' 링크'));
  const area = h('div', { class: 'panel-body' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(h('section', { class: 'card panel', 'data-page': 'links' }, head, area));

  const data = {
    doc: (...p) => ctx.F.doc(ctx.db, 'features', 'links', 'tabs', LINKS_ID, ...p),
    collection: (...p) => ctx.F.collection(ctx.db, 'features', 'links', 'tabs', LINKS_ID, ...p),
  };
  const show = () => {
    area.replaceChildren();
    try { off = linksFeature.mount(area, { ...ctx, data, tab: { id: LINKS_ID, name: '링크' }, editable: ctx.role === 'teacher' }) || off; } catch (e) {
      area.replaceChildren(h('p', { class: 'muted' }, '링크를 불러오지 못했습니다. 아래 "오류 복사"로 알려 주세요.'));
      ctx.reportError(e, '링크 탭');
    }
  };

  (async () => {
    try {
      if (ctx.role === 'teacher') {
        const tab = await ensureLinksTab(ctx);
        if (dead) return;
        const sw = (t) => { const next = publicSwitch(ctx, t, (nt) => { next.replaceWith(sw(nt)); }); return next; };
        head.append(sw(tab));
        show();
      } else {
        // 학생: 공개일 때만 읽을 수 있다(규칙). 아니면 안내만.
        const s = await ctx.F.getDoc(tabRef(ctx)).catch(() => null);
        if (dead) return;
        if (!s?.exists() || !isPublic(s.data())) return area.replaceChildren(h('p', { class: 'muted' }, '선생님이 아직 보여 준 링크가 없습니다.'));
        show();
      }
    } catch (e) { area.replaceChildren(h('p', { class: 'muted' }, '링크를 불러오지 못했습니다.')); ctx.reportError(e, '링크 탭 열기'); }
  })();
  return () => { dead = true; off?.(); };
}
