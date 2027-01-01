// 자료 PDF를 한 쪽씩 크게 보여 주는 화면 부품 (학생 풀기 화면).
// 교사가 Drive에 올린 PDF를 서버 함수 /api/material이 받아 주면 pdf.js로 그린다(Google 키 설정이 필요 없다).
// 받지 못하면 그 파일은 Drive 미리보기 틀로 대신 보여 준다(예전 방식, 쪽 넘기기·확대는 안 됨).
import { h } from './ui.js';
import { PDFJS_VERSION } from './answerkey.js';
import { previewUrl } from '../features/worksheet/model.js';
import { iconEl } from './icons.js';

const PDFJS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;
export const ZOOMS = [1, 1.5, 2, 3];
const MAX_CANVAS_W = 3200;   // 기기 메모리를 지키려고 그림 가로 상한

let pdfjsP = null;
export const loadPdfjs = () => (pdfjsP ||= import(/* @vite-ignore */ `${PDFJS}/pdf.min.mjs`).then((m) => {
  m.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  return m;
}).catch((e) => { pdfjsP = null; throw e; }));

/** 서버 함수(/api/material)가 Drive에서 받아 주는 PDF → 문서. 실패하면 던진다 */
async function openDoc(ctx, wid, file, urlOf) {
  const [pdfjs, res] = await Promise.all([
    loadPdfjs(),
    ctx.user.getIdToken().then((t) => fetch(urlOf ? urlOf(file) : `/api/material?wid=${encodeURIComponent(wid)}&id=${encodeURIComponent(file.driveId)}`, { headers: { authorization: `Bearer ${t}` } })),
  ]);
  if (!res.ok) throw new Error(`http-${res.status}`);
  return pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
}

/**
 * 한 쪽씩 보는 자료 보기. files = [{ driveId, name }]. 돌려줌: { el, destroy }
 * 위쪽 줄: ◀ 이전 · 3 / 12쪽 · 다음 ▶ · 확대/축소. 좌우로 쓸어 넘기거나 ← → 키.
 */
export function materialViewer(ctx, files, { key = 'ws', wid, urlOf } = {}) {
  const stage = h('div', { class: 'pv-stage', tabindex: '0', 'aria-label': '자료 쪽 보기' });
  const label = h('span', { class: 'pv-label', role: 'status', 'aria-live': 'polite' }, '불러오는 중…');
  const nameEl = h('span', { class: 'pv-name muted small' });
  const prev = h('button', { type: 'button', class: 'btn pv-btn', 'aria-label': '이전 쪽', onclick: () => turn(-1) }, iconEl('prev', 18));
  const next = h('button', { type: 'button', class: 'btn pv-btn', 'aria-label': '다음 쪽', onclick: () => turn(1) }, iconEl('next', 18));
  const zoomOut = h('button', { type: 'button', class: 'btn pv-btn', 'aria-label': '작게', onclick: () => setZoom(-1) }, '－');
  const zoomIn = h('button', { type: 'button', class: 'btn pv-btn', 'aria-label': '크게', onclick: () => setZoom(1) }, '＋');
  const zoomLabel = h('span', { class: 'pv-zoom muted small', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'pv-bar' }, prev, label, next, h('span', { class: 'pv-spacer' }), zoomOut, zoomLabel, zoomIn);
  const el = h('section', { class: 'card pv', 'aria-label': '학습 자료' }, bar, nameEl, stage);

  let pages = [];        // { file, doc?, n? } | { file, fallback: true }
  let cur = Number(sessionStorage.getItem(`${key}:page`)) || 0;
  let zoom = Number(localStorage.getItem('pv:zoom')) || 1;
  if (!ZOOMS.includes(zoom)) zoom = 1;
  let token = 0;
  let dead = false;
  const docs = [];

  function turn(d) { show(Math.min(Math.max(cur + d, 0), pages.length - 1)); }
  function setZoom(d) {
    const i = Math.min(Math.max(ZOOMS.indexOf(zoom) + d, 0), ZOOMS.length - 1);
    zoom = ZOOMS[i];
    localStorage.setItem('pv:zoom', String(zoom));
    show(cur);
  }

  async function show(i) {
    if (!pages.length) return;
    cur = i;
    sessionStorage.setItem(`${key}:page`, String(i));
    const mine = ++token;
    const pg = pages[i];
    label.textContent = `${i + 1} / ${pages.length}쪽`;
    prev.disabled = i === 0;
    next.disabled = i === pages.length - 1;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOut.disabled = zoom === ZOOMS[0];
    zoomIn.disabled = zoom === ZOOMS.at(-1);
    nameEl.textContent = files.length > 1 ? pg.file.name : '';
    el.dataset.page = String(i + 1);
    if (pg.fallback) {
      zoomOut.disabled = zoomIn.disabled = true;
      stage.replaceChildren(h('p', { class: 'warn-text small pv-note' }, '이 자료를 불러오지 못해 기본 보기로 보입니다(쪽 넘기기·확대 없음). 새로고침해 보세요.'), h('figure', { class: 'ws-file' },
        h('iframe', { src: previewUrl(pg.file.driveId), title: pg.file.name, allow: 'autoplay' }),
        h('figcaption', {}, h('a', { href: previewUrl(pg.file.driveId), target: '_blank', rel: 'noopener noreferrer' }, `${pg.file.name} 크게 보기 ↗`))));
      return;
    }
    try {
      const page = await pg.doc.getPage(pg.n);
      if (mine !== token || dead) return;
      const v1 = page.getViewport({ scale: 1 });
      const cssW = Math.max(stage.clientWidth || 320, 240) * zoom;
      const px = Math.min(cssW * (window.devicePixelRatio || 1), MAX_CANVAS_W);
      const viewport = page.getViewport({ scale: px / v1.width });
      const canvas = h('canvas', { class: 'pv-canvas', role: 'img', 'aria-label': `${pg.file.name} ${pg.n}쪽` });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = `${cssW}px`;
      await page.render({ canvas, viewport }).promise;
      if (mine !== token || dead) return;
      stage.replaceChildren(canvas);
      stage.scrollTop = 0;
    } catch (e) {
      if (mine === token && !dead) stage.replaceChildren(h('p', { class: 'warn-text' }, '이 쪽을 그리지 못했습니다. 새로고침해 보세요.'));
    }
  }

  // 좌우로 쓸어 넘기기 (확대 중에는 옆으로 밀어 보는 것이 우선이라 끈다)
  let t0 = null;
  stage.addEventListener('touchstart', (e) => { t0 = e.touches.length === 1 && zoom === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!t0) return;
    const dx = e.changedTouches[0].clientX - t0[0];
    const dy = e.changedTouches[0].clientY - t0[1];
    t0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 45) turn(dx < 0 ? 1 : -1);
  }, { passive: true });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { turn(1); e.preventDefault(); } else if (e.key === 'ArrowLeft') { turn(-1); e.preventDefault(); }
  });
  let rt = null;
  let lastW = 0;
  const onResize = () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (stage.clientWidth && Math.abs(stage.clientWidth - lastW) > 8) { lastW = stage.clientWidth; show(cur); } }, 250);
  };
  window.addEventListener('resize', onResize);

  (async () => {
    const out = [];
    for (const file of files) {
      try {
        const doc = await openDoc(ctx, wid, file, urlOf);
        docs.push(doc);
        for (let n = 1; n <= doc.numPages; n++) out.push({ file, doc, n });
      } catch { out.push({ file, fallback: true }); }
      if (dead) return;
    }
    pages = out;
    cur = Math.min(cur, Math.max(pages.length - 1, 0));
    lastW = stage.clientWidth;
    if (!pages.length) { label.textContent = ''; return; }
    show(cur);
  })();

  return {
    el,
    destroy() { dead = true; window.removeEventListener('resize', onResize); clearTimeout(rt); docs.forEach((d) => d.destroy?.()); },
  };
}
