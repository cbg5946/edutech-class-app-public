// 링크 탭(#/links): 링크 모음 하나만 저장한다(features/links/tabs/links, 탭 문서 tabs/links가 공개 여부를 쥔다).
// 교사: 추가·고치기·순서(끌기·▲▼)·숨기기·삭제·보기 방식 / 학생(공개일 때): 숨기지 않은 링크 보기만
// 보기 방식: 'title'(제목만) / 'thumb'(썸네일). 탭마다 저장되어 어느 기기에서나 같다.
// 썸네일: 유튜브는 주소에서 바로 만들고, 다른 사이트는 링크를 넣을 때 /api/link-preview로 한 번 찾아 저장한다.
import { h } from '../../core/ui.js';
import { iconEl } from '../../core/icons.js';
import { move, enableDrag } from '../../core/favorites.js';

export const MAX_LINKS = 100;
const TITLE_MAX = 60;

/** http/https 주소만 허용한다. 'naver.com'처럼 앞부분이 없으면 https://를 붙인다. 안 되면 null */
export function safeUrl(text) {
  let s = String(text ?? '').trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (!/^[^/]+\.[^/]+/.test(s)) return null;
    s = `https://${s}`;
  }
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname) return null;
  return u.href;
}

/** 유튜브 영상 주소면 썸네일 주소, 아니면 '' */
export function youtubeThumb(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
    else id = (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/) || [])[1] || '';
  }
  return /^[\w-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

/** 썸네일 주소: http/https만(https 사이트에서 http 이미지는 브라우저가 https로 바꿔 불러온다). 없거나 이상하면 '' */
export function safeImage(url) {
  if (typeof url !== 'string' || !url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch { return ''; }
}

/** 제목이 비었으면 도메인(www. 제외) */
export function titleFor(title, url) {
  const t = String(title ?? '').trim().slice(0, TITLE_MAX);
  if (t) return t;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/** 저장된 값에서 올바른 것만 */
export function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((x) => ({ url: safeUrl(x?.url), title: x?.title, image: x?.image, hidden: x?.hidden === true }))
    .filter((x) => x.url)
    // image: 썸네일 주소, '' = 찾아봤는데 없음, 필드 없음 = 아직 안 찾아봄 / hidden: 숨긴 링크만 true를 저장
    .map((x) => ({
      title: titleFor(x.title, x.url), url: x.url,
      ...(typeof x.image === 'string' ? { image: safeImage(x.image) } : {}),
      ...(x.hidden ? { hidden: true } : {}),
    }))
    .slice(0, MAX_LINKS);
}

/** 예전 탭마다 따로 있던 링크 목록들을 순서대로 하나로 합친다(같은 주소는 먼저 나온 것만). */
export function mergeLinkSets(sets) {
  const seen = new Set();
  const out = [];
  for (const set of sets) {
    for (const x of cleanItems(set)) {
      if (seen.has(x.url)) continue;
      seen.add(x.url);
      out.push(x);
    }
  }
  return out.slice(0, MAX_LINKS);
}

/** 편집 중 순서 바꾸기: from 위치를 to 위치로 */
export const moveLink = move;

/** 학생·보기 화면에 그릴 링크(숨긴 것 제외). 교사는 숨긴 것도 흐리게 보인다 */
export const shownLinks = (items, editable) => (editable ? items : items.filter((x) => !x.hidden));

/** 썸네일·제목 찾기. 실패해도 오류 없이 { title: '', image: '' } */
export async function fetchPreview(ctx, url) {
  const yt = youtubeThumb(url);
  if (yt) return { title: '', image: yt };
  try {
    const res = await fetch('/api/link-preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) return { title: '', image: '' };
    const d = await res.json();
    return { title: String(d.title || ''), image: safeImage(d.image) };
  } catch { return { title: '', image: '' }; }
}

export const VIEWS = { title: '제목만', thumb: '썸네일' };

function mount(el, ctx) {
  let items = [];
  let view = 'title';
  let draft = null;     // 편집 중인 목록
  let alive = true;
  let stopDrag = null;
  const F = ctx.F;
  const ref = ctx.data.doc();

  const listEl = h('div', { class: 'links', 'data-test': 'links' });
  const tools = h('div', { class: 'link-tools' });
  el.append(tools, listEl);

  async function save(next, nextView = view) {
    const clean = cleanItems(next);
    await F.setDoc(ref, { items: clean, view: nextView, updatedAt: F.serverTimestamp() });
    items = clean;
    view = nextView;
  }

  // 썸네일 보기에서 아직 안 찾아본 링크(2단계 초기에 넣은 것 등)를 교사 화면에서 한 번 채운다
  let filling = false;
  async function fillMissing() {
    if (!ctx.editable || view !== 'thumb' || filling || !items.some((x) => !('image' in x))) return;
    filling = true;
    try {
      const next = [];
      for (const x of items) next.push('image' in x ? x : { ...x, image: (await fetchPreview(ctx, x.url)).image });
      if (!alive || draft || view !== 'thumb') return;   // 기다리는 사이 제목만 보기로 바꿨으면 쓰지 않는다(보기 방식을 되돌리지 않게). 다음에 썸네일을 열 때 다시 채운다
      // 그 사이 목록이 바뀌었으면 주소가 같은 것만 반영
      const found = new Map(next.map((x) => [x.url, x.image]));
      await save(items.map((x) => ('image' in x ? x : { ...x, image: found.get(x.url) ?? '' })), 'thumb');
      draw();
    } catch (e) { ctx.reportError(e, '썸네일 채우기'); } finally { filling = false; }
  }

  // 추가 (교사)
  const titleIn = h('input', { type: 'text', placeholder: '제목 (비우면 주소로)', maxlength: TITLE_MAX, 'aria-label': '링크 제목' });
  const urlIn = h('input', { type: 'text', inputmode: 'url', placeholder: '주소 (예: https://…)', 'aria-label': '링크 주소' });
  const addForm = h('form', { class: 'link-add', onsubmit: async (e) => {
    e.preventDefault();
    const url = safeUrl(urlIn.value);
    if (!url) return ctx.toast('http:// 또는 https://로 시작하는 주소만 넣을 수 있습니다.', { type: 'warn' });
    if (items.length >= MAX_LINKS) return ctx.toast(`링크는 ${MAX_LINKS}개까지입니다.`, { type: 'warn' });
    addBtn.disabled = true;
    addBtn.textContent = '추가 중…';
    try {
      const pv = await fetchPreview(ctx, url);
      await save([...items, { title: titleFor(titleIn.value || pv.title, url), url, image: pv.image }]);
      titleIn.value = urlIn.value = '';
      draw();
    } catch (e2) { ctx.reportError(e2, '링크 저장'); } finally { addBtn.disabled = false; addBtn.textContent = '추가'; }
  } }, titleIn, urlIn);
  const addBtn = h('button', { type: 'submit', class: 'btn primary' }, '추가');
  addForm.append(addBtn);

  const viewSwitch = () => h('div', { class: 'seg-group link-view', role: 'group', 'aria-label': '보기 방식' },
    ...Object.entries(VIEWS).map(([k, label]) => h('button', {
      type: 'button', class: `seg${view === k ? ' on' : ''}`, 'aria-pressed': String(view === k),
      onclick: async () => {
        if (view === k) return;
        const prev = view;
        view = k; draw();
        try { await save(items, k); fillMissing(); } catch (e) { view = prev; draw(); ctx.reportError(e, '보기 방식 저장'); }
      } }, label)));

  function draw() {
    if (!alive) return;
    stopDrag?.();
    stopDrag = null;
    tools.replaceChildren();
    listEl.replaceChildren();
    if (ctx.editable) {
      if (!draft) {
        // 1줄: 보기 방식(왼쪽) · 링크 편집(오른쪽) / 2줄: 추가 칸
        tools.append(
          h('div', { class: 'link-bar' }, viewSwitch(),
            items.length ? h('button', { type: 'button', class: 'btn', onclick: () => { draft = items.map((x) => ({ ...x })); draw(); } }, '링크 편집') : null),
          addForm);
      } else {
        tools.append(h('div', { class: 'link-bar' },
          h('span', { class: 'muted' }, '제목·주소를 고치고, 끌거나 ▲▼로 순서를 바꾸고, 눈 단추로 숨깁니다.'),
          draft.length ? h('span', { class: 'row link-pickbar', id: 'link-pickbar' },
            h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'link-pick-all', 'aria-label': '링크 모두 고르기', checked: draft.every((x) => x.pick),
              onchange: (e) => { for (const x of draft) x.pick = e.currentTarget.checked; draw(); } }), ' 모두 고르기'),
            draft.some((x) => x.pick) ? h('button', { type: 'button', class: 'btn small danger', id: 'link-pick-delete',
              onclick: () => { draft = draft.filter((x) => !x.pick); draw(); } }, `고른 ${draft.filter((x) => x.pick).length}개 삭제`) : null) : null,
          h('span', { class: 'link-bar-btns' },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft = null; draw(); } }, '취소'),
          h('button', { type: 'button', class: 'btn primary', onclick: async () => {
            const bad = draft.find((x) => !safeUrl(x.url));
            if (bad) return ctx.toast(`주소를 확인하세요: ${bad.url || '(빈 주소)'}`, { type: 'warn' });
            // 주소를 바꾼 링크는 썸네일을 다시 찾는다
            const old = new Map(items.map((x) => [x.url, x]));
            const next = draft.map((x) => {
              const url = safeUrl(x.url);
              const prev = old.get(url);
              return { title: x.title, url, ...(prev && 'image' in prev ? { image: prev.image } : {}), ...(x.hidden ? { hidden: true } : {}) };
            });
            try { await save(next); ctx.toast('링크를 저장했습니다.'); } catch (e) { return ctx.reportError(e, '링크 저장'); }
            draft = null; draw(); fillMissing();
          } }, '완료'))));
      }
    }

    if (draft) {
      draft.forEach((x, i) => {
        listEl.append(h('div', { class: `link-edit${x.hidden ? ' is-hidden' : ''}`, 'data-id': String(i) },
          h('input', { type: 'checkbox', class: 'link-pick', checked: !!x.pick, 'aria-label': `${i + 1}번 링크 고르기`, onchange: (e) => { x.pick = e.currentTarget.checked; draw(); } }),
          h('span', { class: 'link-num', 'aria-hidden': 'true', title: '끌어서 순서 바꾸기' }, String(i + 1)),
          h('input', { type: 'text', value: x.title, maxlength: TITLE_MAX, 'aria-label': `${i + 1}번 링크 제목`, oninput: (e) => { x.title = e.target.value; } }),
          h('input', { type: 'text', value: x.url, 'aria-label': `${i + 1}번 링크 주소`, oninput: (e) => { x.url = e.target.value; } }),
          h('span', { class: 'link-edit-btns' },
            h('button', { type: 'button', class: `btn small${x.hidden ? ' on' : ''}`, 'aria-pressed': String(!!x.hidden), 'aria-label': `${i + 1}번 링크 ${x.hidden ? '보이기' : '숨기기'}`,
              onclick: () => { x.hidden = !x.hidden; draw(); } }, x.hidden ? '숨김' : '보임'),
            h('button', { type: 'button', class: 'btn small', 'aria-label': `${i + 1}번 링크 위로`, disabled: i === 0, onclick: () => { draft = moveLink(draft, i, i - 1); draw(); } }, '▲'),
            h('button', { type: 'button', class: 'btn small', 'aria-label': `${i + 1}번 링크 아래로`, disabled: i === draft.length - 1, onclick: () => { draft = moveLink(draft, i, i + 1); draw(); } }, '▼'),
            h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${i + 1}번 링크 삭제`, onclick: () => { draft.splice(i, 1); draw(); } }, '✕'))));
      });
      stopDrag = enableDrag(listEl, (ids) => { draft = ids.map((n) => draft[Number(n)]); draw(); }, '.link-num');
      if (!draft.length) listEl.append(h('p', { class: 'muted' }, '모두 지웠습니다. 완료를 누르면 저장됩니다.'));
      return;
    }

    const list = shownLinks(items, ctx.editable);
    if (!list.length) {
      listEl.append(h('p', { class: 'muted' }, ctx.editable ? '수업 자료·영상 주소를 위에서 추가하세요.' : '아직 링크가 없습니다.'));
      return;
    }
    listEl.classList.toggle('thumbs', view === 'thumb');
    for (const x of list) {
      // 주소는 safeUrl을 거친 http/https만 href에 들어간다
      if (view === 'thumb') {
        const ph = h('span', { class: 'thumb-ph', 'aria-hidden': 'true' }, iconEl('link', 24));
        const img = x.image ? h('img', { src: x.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
          onerror: (e) => e.target.replaceWith(ph) }) : ph;
        listEl.append(h('a', { class: `link-card${x.hidden ? ' is-hidden' : ''}`, href: x.url, target: '_blank', rel: 'noopener noreferrer' },
          h('span', { class: 'thumb' }, img),
          h('span', { class: 'link-title' }, x.title),
          h('span', { class: 'link-host muted small' }, titleFor('', x.url)),
          x.hidden ? h('span', { class: 'link-hidden-tag small' }, '숨김') : null));
        continue;
      }
      listEl.append(h('a', { class: `link-btn${x.hidden ? ' is-hidden' : ''}`, href: x.url, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'link-icon', 'aria-hidden': 'true' }, iconEl('link', 20)),
        h('span', { class: 'link-title' }, x.title),
        h('span', { class: 'link-host muted small' }, titleFor('', x.url)),
        x.hidden ? h('span', { class: 'link-hidden-tag small' }, '숨김') : null));
    }
  }

  listEl.append(h('p', { class: 'muted' }, '불러오는 중…'));
  F.getDoc(ref).then((snap) => {
    if (!alive) return;
    items = cleanItems(snap.data()?.items);
    view = snap.data()?.view === 'thumb' ? 'thumb' : 'title';
    draw();
    fillMissing();
  }).catch((e) => ctx.reportError(e, '링크 불러오기'));

  return () => { alive = false; stopDrag?.(); };
}

/** 링크 탭 화면용: 이 기능의 데이터 위치(고정)로 불러 쓴다 */
export const linksFeature = { id: 'links', name: '링크', icon: 'link', roles: ['teacher', 'student'], mount };
