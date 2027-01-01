// "지도서로 문제 만들기" 창. 설계: STAGE19.md
// 흐름: 지도서 파일(HWP·HWPX·PDF)을 이 기기 안에서 읽기(또는 글 붙여넣기) → 단원 쪽 고르기 → 5문제씩 AI에 보내 만들어지는 대로 보여 주기.
// 지도서 글은 이 창의 변수에만 잠깐 있고 저장하지 않는다(창을 닫으면 지움). AI에는 고른 쪽의 글(8,000자까지)만 보낸다.
import { h } from '../../core/ui.js';
import { callAiGrade } from '../../core/aigrade.js';
import { readPages, fileKind, MAX_FILE_MB } from '../../core/curriculumread.js';
import { pageToText } from '../../core/runjoin.js';
import { parsePageRange } from '../../core/curriculum.js';
import { track } from '../../core/errors.js';
import { driveReady } from '../../core/drive.js';
import { listGuides, saveGuide, loadGuide, trashGuide } from '../../core/driveguide.js';
import { GRADES, SUBJECTS, COUNT_OPTIONS, BATCH, SOURCE_MAX, SAMPLE_TEXT, splitCounts, prepSource, normQuestion, addUnique } from './model.js';
import { ask } from '../../core/ask.js';

const pageText = (page) => pageToText(page.runs);

/**
 * ctx, { grade, subject, unit, getExisting():[문제], onAdd(문제 목록) }
 * 만들어진 문제는 5개마다 onAdd로 바로 넘긴다(중복은 뺌). 돌려줌: dialog
 */
export function openGenerate(ctx, { grade, subject, unit, getExisting, onAdd }) {
  const dialog = h('dialog', { class: 'ev-dialog qz-gen', id: 'qz-gen' });
  document.body.append(dialog);
  let pages = [];           // 쪽별 글(문자열)
  let fileName = '';        // 지금 읽은 지도서 이름(드라이브 보관용)
  let fromDrive = false;
  let stopFlag = false;
  let running = false;
  dialog.addEventListener('close', () => { pages = [];   // 읽은 글은 창과 함께 사라진다(저장하지 않음)
    stopFlag = true; dialog.remove(); });
  const close = () => dialog.close();

  const fileIn = h('input', { type: 'file', accept: '.hwp,.hwpx,.pdf', 'data-test': 'qz-gen-file' });
  const fileMsg = h('p', { class: 'muted small', role: 'status' });
  const pasteIn = h('textarea', { rows: '6', placeholder: '또는 지도서 글을 여기에 붙여 넣으세요', 'aria-label': '지도서 글', 'data-test': 'qz-gen-paste' });
  const rangeIn = h('input', { type: 'text', placeholder: '예: 31-38', autocomplete: 'off', 'aria-label': '읽을 쪽', 'data-test': 'qz-gen-range' });
  const rangeBox = h('label', { class: 'block', hidden: true }, '단원 쪽 번호 ', rangeIn);
  const outline = h('details', { hidden: true }, h('summary', {}, '쪽 미리보기 (쪽마다 첫 줄)'), h('ul', { class: 'qz-outline' }));
  const gradeSel = h('select', { 'aria-label': '학년', 'data-test': 'qz-gen-grade' }, ...GRADES.map((g) => h('option', { value: String(g), selected: String(g) === String(grade) }, `${g}학년`)));
  const subjSel = h('select', { 'aria-label': '과목' }, h('option', { value: '' }, '과목 없음'), ...SUBJECTS.map((s) => h('option', { value: s, selected: s === subject }, s)));
  const countSel = h('select', { 'aria-label': '문제 수', 'data-test': 'qz-gen-count' }, ...COUNT_OPTIONS.map((n) => h('option', { value: String(n), selected: n === 10 }, `${n}문제`)));
  const info = h('p', { class: 'muted small', 'data-test': 'qz-gen-info' });
  const status = h('p', { role: 'status', class: 'qz-gen-status', 'data-test': 'qz-gen-status' });
  const list = h('ol', { class: 'qz-gen-list', 'data-test': 'qz-gen-list' });
  const goBtn = h('button', { type: 'button', class: 'btn primary', 'data-test': 'qz-gen-go', onclick: run }, '문제 만들기');
  const stopBtn = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => { stopFlag = true; stopBtn.disabled = true; } }, '그만 만들기');
  const guideBox = h('div', { class: 'qz-guides', 'data-test': 'qz-guides', hidden: true });
  const saveBtn = h('button', { type: 'button', class: 'btn small', hidden: true, 'data-test': 'qz-drive-save', onclick: saveToDrive }, '내 드라이브에 글 보관');
  const loadBtn = h('button', { type: 'button', class: 'btn small', hidden: !driveReady(ctx), 'data-test': 'qz-drive-open', onclick: openGuides }, '내 드라이브에서 불러오기');
  const sampleBtn = h('button', { type: 'button', class: 'btn ghost small', 'data-test': 'qz-gen-sample', onclick: () => { pasteIn.value = SAMPLE_TEXT; refresh(); } }, '샘플 글로 시험해 보기');

  /** 지금 AI에 보낼 글: 붙여넣은 글이 있으면 그것, 아니면 고른 쪽 */
  function currentText() {
    if (pasteIn.value.trim()) return prepSource(pasteIn.value);
    if (!pages.length) return { text: '', cut: false };
    if (!rangeIn.value.trim()) return { text: '', cut: false };
    const pick = parsePageRange(rangeIn.value, pages.length);
    if (!pick) return { text: '', cut: false, badRange: true };
    return prepSource(pick.map((i) => pages[i]).join('\n\n'));
  }
  function refresh() {
    const t = currentText();
    rangeBox.hidden = !pages.length || !!pasteIn.value.trim();
    outline.hidden = !pages.length || !!pasteIn.value.trim();
    info.textContent = t.badRange ? `쪽 번호를 확인하세요. 예: 31-38 (전체 ${pages.length}쪽, 12쪽까지)`
      : t.text ? `AI에 보낼 글: ${t.text.length.toLocaleString()}자${t.cut ? ` — ${SOURCE_MAX.toLocaleString()}자까지만 보냅니다(뒤쪽은 잘림). 쪽을 줄이면 전체를 쓸 수 있어요.` : ''}` : '';
    goBtn.disabled = running || t.text.length < 30;
  }
  pasteIn.addEventListener('input', refresh);
  rangeIn.addEventListener('input', refresh);

  fileIn.addEventListener('change', async () => {
    const f = fileIn.files?.[0];
    if (!f) return;
    if (!fileKind(f.name)) { fileMsg.textContent = 'HWP·HWPX·PDF 파일만 읽을 수 있습니다. 한글에서 HWPX나 PDF로 저장해 주세요.'; return; }
    fileIn.disabled = true;
    try {
      fileMsg.textContent = '글자를 읽는 중…';
      const raw = await readPages(f, { onProgress: (i, n) => { fileMsg.textContent = `글자를 읽는 중… ${i}/${n}쪽`; } });
      fileName = f.name; fromDrive = false;
      showPages(raw.map(pageText), `${f.name} — 전체 ${raw.length}쪽 (파일 맨 앞이 1쪽, 인쇄된 쪽 번호와 다를 수 있음). 단원 쪽 번호를 입력하세요.`);
    } catch (e) {
      fileMsg.textContent = e.message || '파일을 읽지 못했습니다.';
      pages = [];
      if (!/^cur\//.test(e.code || '')) ctx.reportError?.(e, '지도서 읽기');
    }
    fileIn.disabled = false;
    refresh();
  });

  /** 쪽별 글을 받아 화면에 올린다(파일에서 읽었든 드라이브에서 불러왔든 같다) */
  function showPages(list, message) {
    pages = list;
    fileMsg.textContent = message;
    outline.querySelector('ul').replaceChildren(...pages.slice(0, 400).map((p, i) => h('li', {}, `${i + 1}쪽 ${(p.split('\n').find((l) => l.trim()) || '').trim().slice(0, 40)}`)));
    saveBtn.hidden = fromDrive || !driveReady(ctx);
    saveBtn.disabled = false;
    saveBtn.textContent = '내 드라이브에 글 보관';
    guideBox.hidden = true;
    rangeIn.focus();
  }

  // ----- 내 드라이브에 글 보관·불러오기: 원본 파일이 아니라 쪽별 글만, 교사 본인의 Drive에만(앱 서버에는 저장하지 않음) -----
  async function saveToDrive() {
    saveBtn.disabled = true;
    try {
      await saveGuide(ctx, fileName, pages);
      saveBtn.textContent = '✓ 드라이브에 보관했어요';
      ctx.toast?.('내 드라이브의 "에듀테크 앱 지도서 글" 폴더에 보관했어요.');
    } catch (e) {
      saveBtn.disabled = false;
      fileMsg.textContent = e.message || '드라이브에 보관하지 못했어요.';
      if (!/^drive\//.test(e.code || '')) ctx.reportError?.(e, '지도서 글 보관');
    }
  }
  async function openGuides() {
    guideBox.hidden = false;
    guideBox.replaceChildren(h('p', { class: 'muted small' }, '드라이브에서 찾는 중…'));
    try {
      const list = await listGuides(ctx);
      guideBox.replaceChildren(...(list.length ? list.map((g) => h('div', { class: 'row qz-guide', 'data-guide': g.name },
        h('span', { class: 'qz-guide-name' }, `${g.name} `, h('i', { class: 'muted small' }, new Date(g.modifiedTime).toLocaleDateString('ko-KR'))),
        h('button', { type: 'button', class: 'btn small primary', onclick: () => pickGuide(g) }, '불러오기'),
        h('button', { type: 'button', class: 'btn ghost small danger', onclick: async () => {
          if (!(await ask(`"${g.name}" 보관 글을 드라이브 휴지통으로 보낼까요?`, { danger: true }))) return;
          try { await trashGuide(ctx, g.id); await openGuides(); } catch (e) { fileMsg.textContent = e.message; }
        } }, '지우기')))
        : [h('p', { class: 'muted small' }, '보관한 지도서 글이 없어요. 파일을 읽은 뒤 "내 드라이브에 글 보관"을 누르면 다음부터 여기서 불러올 수 있어요.')]));
    } catch (e) {
      guideBox.replaceChildren(h('p', { class: 'form-error' }, e.message || '드라이브를 읽지 못했어요.'));
      if (!/^drive\//.test(e.code || '')) ctx.reportError?.(e, '지도서 글 목록');
    }
  }
  async function pickGuide(g) {
    guideBox.replaceChildren(h('p', { class: 'muted small' }, '불러오는 중…'));
    try {
      const out = await loadGuide(ctx, g.id);
      fileName = g.name; fromDrive = true;
      showPages(out.pages, `${g.name} (내 드라이브에서 불러옴) — 전체 ${out.pages.length}쪽. 단원 쪽 번호를 입력하세요.`);
      refresh();
    } catch (e) { guideBox.replaceChildren(h('p', { class: 'form-error' }, e.message || '불러오지 못했어요.')); }
  }

  async function run() {
    const t = currentText();
    if (t.text.length < 30 || running) return;
    running = true; stopFlag = false;
    goBtn.disabled = true; stopBtn.hidden = false; stopBtn.disabled = false;
    list.replaceChildren();
    const want = Number(countSel.value);
    const batches = splitCounts(want, BATCH);
    const common = { grade: Number(gradeSel.value), ...(subjSel.value ? { subject: subjSel.value } : {}), ...(unit ? { unit: String(unit).slice(0, 40) } : {}) };
    let made = 0; let dropped = 0; let usage = null;
    const seen = [...getExisting().map((q) => q.text)];
    try {
      for (let b = 0; b < batches.length && !stopFlag; b++) {
        status.textContent = `문제를 만드는 중… ${made}/${want}`;
        const out = await callAiGrade(ctx, {
          task: 'quiz', text: t.text, count: batches[b], part: b + 1, parts: batches.length,
          avoid: seen.slice(-20).map((x) => x.slice(0, 80)), ...common,
        });
        usage = out.usage;
        dropped += out.quiz.dropped || 0;
        const fresh = out.quiz.items.map((q) => normQuestion(q)).filter(Boolean);
        const { list: merged } = addUnique(getExisting(), fresh);
        const add = merged.slice(getExisting().length);
        for (const q of add) { seen.push(q.text); list.append(h('li', {}, q.text)); }
        made += add.length;
        if (add.length) onAdd(add.map((q) => ({ ...q, _ai: true })));
      }
      status.textContent = made ? `${made}문제를 추가했어요. 닫고 하나씩 확인·고쳐 주세요.${dropped ? ` (형식이 맞지 않아 뺀 문제 ${dropped}개)` : ''}${usage ? ` AI 사용: 이번 달 ${usage.calls}/${usage.limit}회` : ''}`
        : '글에서 문제를 만들지 못했어요. 쪽을 바꾸거나 글을 늘려 보세요.';
      track(`퀴즈 AI 생성 ${made}문제`);
    } catch (e) {
      status.textContent = `${made ? `${made}문제까지 추가했어요. ` : ''}${e.message || 'AI 호출에 실패했어요.'}`;
      if (!/^ai\//.test(e.code || '')) ctx.reportError?.(e, '퀴즈 문제 만들기');
    }
    running = false; stopBtn.hidden = true; refresh();
  }

  dialog.append(
    h('div', { class: 'cur-head' }, h('h2', {}, '지도서로 문제 만들기'), h('button', { type: 'button', class: 'btn ghost small', onclick: close, 'aria-label': '닫기' }, '✕')),
    h('p', { class: 'muted small' }, `HWP·HWPX·PDF(${MAX_FILE_MB}MB까지). 파일은 이 기기 안에서만 읽고, 고른 쪽의 글만(8,000자까지) AI에 보냅니다. 지도서 글은 앱 서버에 저장하지 않고, 문제를 만든 뒤 지웁니다(원하면 "내 드라이브에 글 보관"으로 선생님 본인의 Google Drive에만 글을 보관해 다음에 파일을 다시 올리지 않고 쓸 수 있어요. 원본 파일이 아니라 쪽별 글만 보관하고 공유하지 않습니다). 출판사 저작물이므로 문제는 수업용으로만 쓰세요.`),
    h('label', { class: 'block' }, '지도서 파일', fileIn), h('div', { class: 'row' }, loadBtn, saveBtn), guideBox, fileMsg, rangeBox, outline, pasteIn, h('div', { class: 'row' }, sampleBtn),
    h('div', { class: 'row' }, h('label', {}, '학년 ', gradeSel), h('label', {}, '과목 ', subjSel), h('label', {}, '문제 수 ', countSel)),
    info, status, list,
    h('div', { class: 'row ev-actions' }, stopBtn, h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: close }, '닫기'), goBtn));
  refresh();
  dialog.showModal();
  return dialog;
}
