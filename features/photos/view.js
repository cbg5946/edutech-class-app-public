// 사진첩 #/photos (교사 전용). 촬영·앨범 선택 → 압축 → 교사 Drive에 올림 → 월·날짜별로 자동 정리. STAGE21.md
import { h, setTitle, toast } from '../../core/ui.js';
import { iconEl } from '../../core/icons.js';
import { driveReady, getToken } from '../../core/drive.js';
import { addDirty } from '../../core/dirty.js';
import { dateKey, monthOf, isMonth, shiftMonth, groupByDate, camReason } from './model.js';
import { uploadPhoto, listMonth, blobUrl, removePhoto } from './data.js';
import { ask } from '../../core/ask.js';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dayLabel = (s) => { const [y, m, d] = s.split('-').map(Number); return `${m}월 ${d}일 (${WEEK[new Date(y, m - 1, d).getDay()]})`; };
const monthLabel = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;

export async function photosPage(el, params, ctx) {
  setTitle('사진첩');
  if (!driveReady(ctx)) {
    el.replaceChildren(h('section', { class: 'page' }, h('h1', {}, '사진첩'),
      h('p', { class: 'muted' }, 'Drive 연결 설정이 없습니다. INSTALL.md 9절의 Google 연결(GOOGLE_OAUTH_CLIENT_ID)을 먼저 해 주세요.')));
    return;
  }
  let month = isMonth(params.month) ? params.month : monthOf(dateKey(Date.now()));
  let photos = [];
  let loading = false;
  let failed = [];                 // 올리지 못한 사진 { file, when, seq }. 화면을 닫기 전까지 "다시 올리기"로 재시도
  const urls = new Map();          // 미리보기 id → blob 주소
  let observer = null;
  let selecting = false;
  const selected = new Set();      // 선택한 미리보기 id
  let order = [];                  // 화면에 보이는 순서의 사진(전체화면에서 이전·다음)
  let viewing = -1;

  const status = h('p', { class: 'muted', id: 'ph-status', 'aria-live': 'polite' });
  const list = h('div', { id: 'ph-list' });
  const retryBox = h('div', { class: 'row', id: 'ph-retry', hidden: true });
  addDirty(() => failed.length > 0);
  const monthInput = h('input', { type: 'month', id: 'ph-month', 'aria-label': '월 고르기', value: month, onchange: (e) => { if (isMonth(e.target.value)) { month = e.target.value; load(); } } });
  const dialog = h('dialog', { class: 'ph-viewer', id: 'ph-dialog' });

  const pick = (capture) => h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, capture: capture ? 'environment' : null,
    onchange: async (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await upload(files); } });
  const camInput = pick(true);
  const albumInput = pick(false);

  function drawRetry() {
    retryBox.hidden = !failed.length;
    retryBox.replaceChildren(...(failed.length ? [
      h('span', { id: 'ph-failed' }, `올리지 못한 사진 ${failed.length}장 (이 화면을 닫으면 사라집니다)`),
      h('button', { type: 'button', class: 'btn primary', id: 'ph-retry-btn', onclick: () => { const j = failed; failed = []; enqueue(j); } }, '다시 올리기'),
      h('button', { type: 'button', class: 'btn small ghost', id: 'ph-giveup', onclick: async () => { if (await ask('올리지 못한 사진을 버릴까요?', { ok: '버리기', danger: true })) { failed = []; drawRetry(); } } }, '버리기')] : []));
  }

  const seqs = new Map();
  const jobOf = (file, when) => {
    const key = Math.floor(when / 1000);
    const seq = seqs.get(key) || 0; seqs.set(key, seq + 1);
    return { file, when, seq };
  };
  const upload = (files) => enqueue(files.map((f) => jobOf(f, f.lastModified || Date.now())));

  let queue = [];
  let busy = false;
  const enqueue = (jobs) => { queue.push(...jobs); failed = []; drawRetry(); pump(); };

  /** 대기열을 차례로 올린다(촬영 중에도 계속). 실패하면 남은 사진 전부를 failed에 두고 "다시 올리기"로 이어 올린다. */
  async function pump() {
    if (busy || !queue.length) return;
    busy = true;
    let ok = 0; let lastWhen = null;
    try { await getToken(ctx); } catch (e) { failed = queue.splice(0); busy = false; drawRetry(); return ctx.reportError(e, '사진 올리기'); }   // 권한 창은 누른 직후에 열어야 막히지 않는다
    while (queue.length) {
      status.textContent = `올리는 중… (남은 사진 ${queue.length}장)`;
      const j = queue[0];
      try { await uploadPhoto(ctx, j.file, j.when, j.seq); queue.shift(); ok += 1; lastWhen = j.when; } catch (e) { failed = queue.splice(0); ctx.reportError(e, '사진 올리기'); break; }
    }
    busy = false;
    status.textContent = '';
    drawRetry();
    if (ok) toast(`${ok}장 올렸습니다.`);
    if (ok && !camDialog.open) { month = monthOf(dateKey(lastWhen)); await load(); }
  }

  // ----- 연속 촬영: 셔터를 누를 때마다 바로 대기열에 넣어 올린다. 기본 카메라 앱은 한 번에 1장뿐이라 앱 안에서 직접 찍는다 -----
  let stream = null;
  let shots = 0;
  const video = h('video', { class: 'ph-video', autoplay: true, muted: true, playsInline: true });
  const shotCount = h('span', { id: 'ph-shots', 'aria-live': 'polite' });
  const camDialog = h('dialog', { class: 'ev-dialog ph-cam-dialog', id: 'ph-cam-dialog',
    onclose: () => { stopCam(); load(); } },
    video,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn primary', id: 'ph-shutter', onclick: shoot }, h('span', { class: 'btn-ico' }, iconEl('camera', 18), '찰칵')),
      shotCount,
      h('button', { type: 'button', class: 'btn', id: 'ph-cam-done', onclick: () => camDialog.close() }, '끝내기')));

  function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; }

  const camNote = h('div', { class: 'row', id: 'ph-camnote', hidden: true, role: 'alert' });
  /** 앱 안 카메라를 못 열 때: 이유를 보이고, 원하면 기본 카메라 앱(1장씩)으로 찍게 한다. 말없이 넘어가지 않는다. */
  function camFail(msg) {
    camNote.hidden = false;
    camNote.replaceChildren(h('span', {}, msg),
      h('button', { type: 'button', class: 'btn small', id: 'ph-cam-basic', onclick: () => camInput.click() }, '기본 카메라로 1장씩 찍기'));
  }

  async function startCam() {
    camNote.replaceChildren(); camNote.hidden = true;
    if (!navigator.mediaDevices?.getUserMedia) return camFail(camReason(null, navigator.userAgent));
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
    } catch (e) {
      return camFail(camReason(e, navigator.userAgent));
    }
    shots = 0; shotCount.textContent = '';
    video.srcObject = stream;
    camDialog.showModal();
    video.play?.().catch(() => {});
  }

  async function shoot() {
    if (!stream || !video.videoWidth) return;
    const when = Date.now();
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    if (!blob) return toast('사진을 찍지 못했습니다. 다시 눌러 주세요.', { type: 'error' });
    shots += 1;
    shotCount.textContent = `찍은 사진 ${shots}장`;
    enqueue([jobOf(blob, when)]);
  }

  async function load() {
    if (loading) return;
    loading = true;
    monthInput.value = month;
    status.textContent = '불러오는 중…';
    try { photos = await listMonth(ctx, month); } catch (e) { loading = false; status.textContent = ''; return ctx.reportError(e, '사진 목록'); }
    loading = false;
    status.textContent = '';
    draw();
  }

  function thumb(p) {
    const img = h('img', { alt: `${dayLabel(p.date)} 사진`, class: 'ph-img', loading: 'lazy' });
    const mark = h('span', { class: 'ph-check', 'aria-hidden': 'true' }, '✓');
    const b = h('button', { type: 'button', class: 'ph-cell', 'aria-label': `${dayLabel(p.date)} 사진`, 'aria-pressed': selecting ? String(selected.has(p.id)) : null,
      onclick: () => {
        if (!selecting) return open(order.indexOf(p));
        if (selected.has(p.id)) selected.delete(p.id); else selected.add(p.id);
        b.classList.toggle('sel', selected.has(p.id)); b.setAttribute('aria-pressed', String(selected.has(p.id)));
        drawBar();
      } }, img, mark);
    b.classList.toggle('sel', selecting && selected.has(p.id));
    b._load = async () => {
      if (urls.has(p.id)) { img.src = urls.get(p.id); return; }
      try { const u = await blobUrl(ctx, p.id); urls.set(p.id, u); img.src = u; } catch { b.classList.add('ph-fail'); }
    };
    return b;
  }

  function draw() {
    observer?.disconnect();
    observer = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { observer.unobserve(e.target); e.target._load?.(); } }, { rootMargin: '300px' });
    const groups = groupByDate(photos);
    order = groups.flatMap((g) => g.items);
    for (const id of [...selected]) if (!photos.some((x) => x.id === id)) selected.delete(id);
    list.replaceChildren(...(groups.length ? groups.map((g) => h('section', { class: 'ph-day', dataset: { date: g.date } },
      h('h2', {}, dayLabel(g.date), h('span', { class: 'muted' }, ` ${g.items.length}장`)),
      h('div', { class: 'ph-grid' }, ...g.items.map((p) => { const c = thumb(p); observer.observe(c); return c; }))))
      : [h('p', { class: 'muted', id: 'ph-empty' }, `${monthLabel(month)}에 올린 사진이 없습니다.`)]));
    drawBar();
  }

  // ----- 여러 장 선택해서 지우기 -----
  const bar = h('div', { class: 'row ph-selbar', id: 'ph-selbar' });
  function toggleSelect() { selecting = !selecting; selected.clear(); draw(); }
  function drawBar() {
    el.querySelector('.photos')?.classList.toggle('selecting', selecting);
    const n = selected.size;
    bar.replaceChildren(
      h('button', { type: 'button', class: `btn small${selecting ? ' primary' : ''}`, id: 'ph-select', 'aria-pressed': String(selecting), onclick: toggleSelect, disabled: !photos.length && !selecting }, selecting ? '선택 끝내기' : '선택'),
      ...(selecting ? [
        h('span', { id: 'ph-count', 'aria-live': 'polite' }, `${n}장 선택`),
        h('button', { type: 'button', class: 'btn small', id: 'ph-all', onclick: () => { if (n === photos.length) selected.clear(); else photos.forEach((x) => selected.add(x.id)); draw(); } }, n === photos.length && n ? '모두 해제' : '모두 선택'),
        h('button', { type: 'button', class: 'btn small danger', id: 'ph-del-sel', disabled: !n, onclick: deleteSelected }, '선택한 사진 지우기')] : []));
  }
  async function deleteSelected() {
    const targets = photos.filter((x) => selected.has(x.id));
    if (!targets.length) return;
    if (!(await ask(`선택한 ${targets.length}장을 지울까요? Drive 휴지통으로 가고 30일 뒤 완전히 지워집니다.`, { ok: '지우기', danger: true }))) return;
    let ok = 0;
    for (const [i, t] of targets.entries()) {
      status.textContent = `지우는 중… ${i + 1}/${targets.length}`;
      try { await removePhoto(ctx, t); photos = photos.filter((x) => x.id !== t.id); selected.delete(t.id); ok += 1; } catch (e) { ctx.reportError(e, '사진 지우기'); break; }
    }
    status.textContent = '';
    if (ok === targets.length) selecting = false;
    draw();
    if (ok) toast(`${ok}장 지웠습니다.`);
  }

  // ----- 전체화면 보기 -----
  let viewUrl = null;
  async function open(i) {
    if (i < 0 || i >= order.length) return;
    viewing = i;
    const p = order[i];
    const img = h('img', { alt: `${dayLabel(p.date)} 사진`, class: 'ph-full' });
    dialog.replaceChildren(
      h('div', { class: 'ph-view-top' },
        h('span', { id: 'ph-view-title' }, `${dayLabel(p.date)} · ${p.name} (${i + 1}/${order.length})`),
        h('button', { type: 'button', class: 'btn small', id: 'ph-close', onclick: () => dialog.close() }, '닫기')),
      h('div', { class: 'ph-view-body' },
        h('button', { type: 'button', class: 'btn ph-arrow', id: 'ph-view-prev', 'aria-label': '이전 사진', disabled: i === 0, onclick: () => open(i - 1) }, '‹'),
        img,
        h('button', { type: 'button', class: 'btn ph-arrow', id: 'ph-view-next', 'aria-label': '다음 사진', disabled: i === order.length - 1, onclick: () => open(i + 1) }, '›')),
      h('div', { class: 'ph-view-bottom' },
        h('button', { type: 'button', class: 'btn danger', id: 'ph-del', onclick: async () => {
          if (!(await ask('이 사진을 지울까요? Drive 휴지통으로 가고 30일 뒤 완전히 지워집니다.', { ok: '지우기', danger: true }))) return;
          try { await removePhoto(ctx, p); } catch (e) { return ctx.reportError(e, '사진 지우기'); }
          photos = photos.filter((x) => x.id !== p.id); selected.delete(p.id); draw(); toast('지웠습니다.');
          if (order.length) open(Math.min(i, order.length - 1)); else dialog.close();
        } }, '지우기')));
    if (!dialog.open) dialog.showModal();
    if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
    try { const u = await blobUrl(ctx, p.fullId || p.id); if (viewing !== i) return URL.revokeObjectURL(u); viewUrl = u; img.src = u; }
    catch (e) { ctx.reportError(e, '사진 열기'); }
  }
  dialog.addEventListener('close', () => { viewing = -1; if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; } });
  dialog.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') open(viewing - 1); else if (e.key === 'ArrowRight') open(viewing + 1); });

  el.replaceChildren(h('section', { class: 'page photos' },
    h('h1', {}, '사진첩'),
    h('p', { class: 'muted' }, '선생님 Drive에만 저장되고 학생·학부모에게는 보이지 않습니다. 올릴 때 긴 변 2000px로 줄입니다.'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn primary', id: 'ph-cam', onclick: startCam }, h('span', { class: 'btn-ico' }, iconEl('camera', 18), '사진 찍기')),
      h('button', { type: 'button', class: 'btn', id: 'ph-album', onclick: () => albumInput.click() }, '앨범에서 고르기'),
      camInput, albumInput),
    h('div', { class: 'row ph-nav' },
      h('button', { type: 'button', class: 'btn small', id: 'ph-prev', 'aria-label': '이전 달', onclick: () => { month = shiftMonth(month, -1); load(); } }, '‹'),
      monthInput,
      h('button', { type: 'button', class: 'btn small', id: 'ph-next', 'aria-label': '다음 달', onclick: () => { month = shiftMonth(month, 1); load(); } }, '›')),
    camNote, retryBox, status, bar, list, dialog, camDialog));
  drawRetry();
  drawBar();
  await load();
  return () => { stopCam(); observer?.disconnect(); for (const u of urls.values()) URL.revokeObjectURL(u); };
}
