// 공지사항(교사): 목록 #/notices, 보기·현황 #/notice/:id, 쓰기·고치기 #/notice-edit/:id (새 공지는 id가 new). STAGE8.md.
// 읽음·제출·서명 현황은 실시간으로 보이고, 알림은 "알림 보내기"를 누를 때만 간다(수동).
import { iconEl } from './icons.js';
import { h, kids, setTitle, keepView } from './ui.js';
import { setDirty } from './dirty.js';
import { go } from './router.js';
import { track } from './errors.js';
import { uploadPublic, trash, driveReady } from './drive.js';
import { penView } from './pen.js';
import { toCsv, csvFileName, download } from './backup.js';
import { scanForm } from './formscan.js';
import { loadParentCodes } from './accounts.js';
import { ask } from './ask.js';
import { createPicker } from './picklist.js';
import { createPager } from './loadmore.js';
import {
  LIMITS, FIELD_TYPES, fileKind, newField, cleanForm, formFromScan, checkNotice, targets, isClosed,
  dueLabel, dueFromInput, dueToInput, statusRows, summarize, resultRows, answerText, breakingFormChanges,
  pdfName, tally, copyOf, fileInUse, TEMPLATES, fromTemplate, untouchedLabels, parentCounts, groupReads, guardiansFrom,
} from './noticemodel.js';

const ms = (t) => t?.toMillis?.() || 0;
const when = (t) => { const d = t?.toDate ? t.toDate() : t ? new Date(t) : null; return d ? `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
/** 열람 칸: 보호자가 한 명이면 시각만, 두 명이면 '어머니 12/14 10:40 · 아버지 –' */
const readCell = (r) => {
  if ((r.readers || []).length <= 1) return r.readAt ? when(r.readAt) : '–';
  return kids(r.readers.map((x, i) => h('span', { class: x.at ? '' : 'muted', 'data-g': x.g }, `${i ? ' · ' : ''}${x.name} ${x.at ? when(x.at) : '–'}`)));
};
const audienceText = (n) => (n.audience === 'some' ? `선택한 학생 ${(n.sids || []).length}명` : '학급 전체');

// ---------- 목록 ----------
/** 공지와 읽음·제출 기록을 모두 지운다(첨부 파일은 다른 공지가 안 쓰면 휴지통으로) */
async function deleteNotice(ctx, id, files) {
  const { F, db } = ctx;
  for (const col of ['noticeReads', 'noticeReplies']) {
    const s = await F.getDocs(F.query(F.collection(db, col), F.where('nid', '==', id)));
    await Promise.all(s.docs.map((x) => F.deleteDoc(x.ref)));
  }
  await F.deleteDoc(F.doc(db, 'notices', id));
  trashUnused(ctx, files || [], id);
}

export function noticeListPage(el, _p, ctx) {
  setTitle('공지사항');
  let notices = [];
  const list = h('div', { class: 'notice-list', id: 'notice-list' }, h('p', { class: 'muted' }, '불러오는 중…'));
  const pg = createPager(15);
  const pk = createPicker({
    ctx, noun: '공지', ids: () => pg.visible(notices).map((n) => n.id), total: () => notices.length,
    message: (ids) => `공지 ${ids.length}개를 지웁니다. 학부모의 읽음·제출·서명 기록도 함께 지워지며 되돌릴 수 없습니다. 필요하면 먼저 결과 CSV를 받으세요.`,
    again: (ids) => `정말 공지 ${ids.length}개를 지울까요? 지운 뒤에는 읽음·제출·서명 기록을 다시 볼 수 없습니다.`,
    remove: async (ids) => { for (const id of ids) await deleteNotice(ctx, id, notices.find((n) => n.id === id)?.files); },
    reload: async () => {},
  });
  el.append(
    h('div', { class: 'section-head' }, h('h1', {}, '공지사항'), h('a', { class: 'btn primary', id: 'notice-new', href: '#/notice-edit/new' }, '＋ 새 공지')),
    h('p', { class: 'muted small' }, '가정통신문을 올리고, 학부모가 읽었는지·제출했는지 확인합니다. 알림은 공지 화면의 "알림 보내기"를 누를 때만 갑니다.'),
    parentTotals(ctx),
    h('section', { class: 'card' }, pk.bar, list));
  function draw() {
    pk.resetBoxes();
    if (!notices.length) { pk.sync(); return list.replaceChildren(h('p', { class: 'muted' }, '아직 공지가 없습니다. "새 공지"로 첫 공지를 올려 보세요.')); }
    list.replaceChildren(...pg.visible(notices).map((n) => {
      const count = h('span', { class: 'ni-count small', 'data-count': n.id });
      fillCounts(ctx, n, count);
      return h('div', { class: 'row notice-pick-row' }, pk.box(n.id, n.title),
        h('a', { class: 'notice-item', href: `#/notice/${n.id}`, 'data-notice': n.id },
          h('span', { class: 'ni-title' }, n.title, ' ', count),
          h('span', { class: 'ni-meta muted small' }, [when(n.createdAt), audienceText(n), n.form ? `제출 필요${n.dueAt ? ` · 마감 ${dueLabel(n.dueAt)}` : ''}` : '', n.lastPushAt ? `알림 ${when(n.lastPushAt)}` : '알림 안 보냄'].filter(Boolean).join(' · ')),
          h('span', { class: `badge ${n.published ? 'st-공개' : ''}` }, n.published ? '공개' : '비공개')));
    }), ...kids(pg.row(notices.length, (btn) => keepView(draw, btn))));
    pk.sync();
  }
  return ctx.F.onSnapshot(ctx.F.query(ctx.F.collection(ctx.db, 'notices'), ctx.F.orderBy('createdAt', 'desc')), (snap) => {
    notices = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    draw();
  }, (e) => ctx.reportError(e, '공지 목록'));
}

/** 학부모 전체 인원 줄: 학급 학생 수, 코드로 들어올 수 있는 학부모 수, 알림을 켠 학부모 수 */
export function parentTotals(ctx) {
  const box = h('p', { class: 'parent-totals small', id: 'parent-totals' }, '학부모 인원 확인 중…');
  const { F, db } = ctx;
  Promise.all([ctx.roster(), F.getDocs(F.collection(db, 'parentAccess')), F.getDocs(F.collection(db, 'pushDevices'))]).then(([roster, acc, dev]) => {
    const t = parentCounts(roster, acc.docs.map((d) => ({ id: d.id, ...d.data() })), dev.docs.map((d) => ({ id: d.id, ...d.data() })));
    box.replaceChildren(h('b', {}, `학부모 전체 ${t.parents}명`), ` (학생 ${t.students}명 중 코드 발급 ${t.families}가정) · 알림 켠 학부모 ${t.pushOn}가정`,
      t.noCode ? h('span', { class: 'warn-text' }, ` · 코드 없는 학생 ${t.noCode}명`) : '');
  }).catch((e) => { box.textContent = '학부모 인원을 불러오지 못했습니다.'; ctx.reportError(e, '학부모 인원'); });
  return box;
}

/** 공지 하나의 대상·열람·제출 수(읽음은 문서를 받아 가정 수로, 제출은 집계 조회) */
export async function noticeCounts(ctx, n) {
  const { F, db } = ctx;
  const roster = await ctx.roster();
  const total = targets(n, roster).length;
  const q = (col) => F.getCountFromServer(F.query(F.collection(db, col), F.where('nid', '==', n.id))).then((s) => s.data().count);
  // 읽음은 보호자마다 기록되므로 학생(가정) 수로 센다
  const readSids = F.getDocs(F.query(F.collection(db, 'noticeReads'), F.where('nid', '==', n.id))).then((s) => new Set(s.docs.map((d) => d.data().sid)).size);
  const [read, submitted] = await Promise.all([readSids, n.form ? q('noticeReplies') : 0]);
  return { total, unread: Math.max(total - read, 0), missing: n.form ? Math.max(total - submitted, 0) : 0 };
}
function fillCounts(ctx, n, el) {
  if (!n.published) return;
  noticeCounts(ctx, n).then((c) => {
    el.textContent = [`대상 ${c.total}명`, c.unread ? `미열람 ${c.unread}` : '', c.missing ? `미제출 ${c.missing}` : '', !c.unread && !c.missing ? '모두 확인' : ''].filter(Boolean).join(' · ');
    el.className = `ni-count small ${c.unread || c.missing ? 'warn-text' : 'ok-text'}`;
  }).catch(() => {});
}

/** 교사 메인: 공개 중이고 아직 확인이 덜 된 공지(최근 5개) */
export function homeNoticeCard(ctx) {
  const list = h('div', { class: 'notice-list', id: 'home-notices' }, h('p', { class: 'muted small' }, '불러오는 중…'));
  const card = h('section', { class: 'card', id: 'home-notice-card' },
    h('div', { class: 'section-head' }, h('h2', {}, '공지 확인 현황'), h('a', { class: 'btn ghost', href: '#/notices' }, '공지사항')), list);
  const { F, db } = ctx;
  F.getDocs(F.query(F.collection(db, 'notices'), F.orderBy('createdAt', 'desc'), F.limit(10))).then(async (snap) => {
    const open = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((n) => n.published && !isClosed(n));
    const rows = [];
    for (const n of open) {
      const c = await noticeCounts(ctx, n);
      if (c.unread || c.missing) rows.push({ n, c });
      if (rows.length >= 5) break;
    }
    if (!rows.length) return list.replaceChildren(h('p', { class: 'muted small' }, '확인이 남은 공지가 없습니다.'));
    list.replaceChildren(...rows.map(({ n, c }) => h('a', { class: 'notice-item', href: `#/notice/${n.id}`, 'data-notice': n.id },
      h('span', { class: 'ni-title' }, n.title),
      h('span', { class: 'ni-meta small warn-text' }, [c.unread ? `미열람 ${c.unread}명` : '', c.missing ? `미제출 ${c.missing}명` : '', n.dueAt ? `마감 ${dueLabel(n.dueAt)}` : ''].filter(Boolean).join(' · ')))));
  }).catch((e) => { list.replaceChildren(h('p', { class: 'muted small' }, '불러오지 못했습니다.')); ctx.reportError(e, '메인 공지 현황'); });
  return card;
}

// ---------- 쓰기·고치기 ----------
export async function noticeEditPage(el, { id }, ctx) {
  const { F, db } = ctx;
  const isNew = id === 'new';
  setTitle(isNew ? '새 공지' : '공지 고치기');
  const roster = await ctx.roster();
  const d = { title: '', body: '', audience: 'all', sids: [], files: [], published: true, dueAt: null, form: null };
  let existing = null;
  if (!isNew) {
    const s = await F.getDoc(F.doc(db, 'notices', id));
    if (!s.exists()) { el.append(h('p', {}, '없는 공지입니다. '), h('a', { class: 'btn', href: '#/notices' }, '목록으로')); return; }
    existing = s.data();
    Object.assign(d, { title: existing.title, body: existing.body || '', audience: existing.audience, sids: [...existing.sids], files: [...(existing.files || [])],
      published: existing.published, dueAt: existing.dueAt?.toDate?.() || null, form: existing.form ? structuredClone(existing.form) : null });
  }
  const nid = isNew ? F.doc(F.collection(db, 'notices')).id : id;
  const localFiles = new Map();   // 이번에 올린 파일 원본(서식 찾기에 쓴다)
  const uploadedNow = [];         // 이번에 올린 Drive 파일: 저장하지 않고 나가면 휴지통으로
  let saved = false;
  let edited = false;
  el.addEventListener('input', () => { edited = true; });
  el.addEventListener('change', () => { edited = true; });
  setDirty(() => !saved && (edited || uploadedNow.length > 0));   // 경로 표시줄로 나갈 때 묻는다
  let replyCount = 0;             // 이미 받은 제출 수(서식을 바꿀 때 경고)
  if (!isNew) {
    try { replyCount = (await F.getCountFromServer(F.query(F.collection(db, 'noticeReplies'), F.where('nid', '==', id)))).data().count; } catch (e) { ctx.reportError(e, '제출 수 확인'); }
  }
  const removed = [];             // 저장할 때 Drive 휴지통으로 보낼 파일

  const err = h('p', { class: 'warn-text', id: 'notice-error', role: 'alert' });
  const title = h('input', { id: 'notice-title', type: 'text', maxlength: String(LIMITS.title), value: d.title, placeholder: '예: 현장체험학습 안내', oninput: (e) => { d.title = e.target.value; } });
  const body = h('textarea', { id: 'notice-body', rows: '5', maxlength: String(LIMITS.body), placeholder: '학부모께 전할 말(선택)', oninput: (e) => { d.body = e.target.value; } }, d.body);

  // 대상
  const pick = h('div', { class: 'notice-pick', id: 'notice-pick' });
  const drawPick = () => {
    pick.replaceChildren(...(d.audience === 'some' ? roster.filter((s) => s.active !== false).map((s) => h('label', { class: 'rf-opt' },
      h('input', { type: 'checkbox', checked: d.sids.includes(s.sid), 'data-sid': s.sid, onchange: (e) => { d.sids = e.target.checked ? [...d.sids, s.sid] : d.sids.filter((x) => x !== s.sid); } }), ` ${s.number}번`)) : []));
  };
  const audience = h('div', { class: 'row', role: 'radiogroup', 'aria-label': '받는 사람' },
    ...[['all', '학급 전체'], ['some', '학생 선택']].map(([v, t]) => h('label', { class: 'rf-opt' },
      h('input', { type: 'radio', name: 'aud', value: v, checked: d.audience === v, onchange: () => { d.audience = v; drawPick(); } }), ` ${t}`)));
  drawPick();

  // 파일
  const filesBox = h('div', { id: 'notice-files' });
  const drawFiles = () => {
    const input = h('input', { type: 'file', accept: '.pdf,.hwp,.hwpx,.png,.jpg,.jpeg', multiple: true, hidden: true, 'aria-label': '파일 고르기' });
    input.addEventListener('change', () => { const l = [...input.files]; input.value = ''; addFiles(l); });
    filesBox.replaceChildren(
      h('ul', { class: 'ws-files' }, d.files.map((f, i) => h('li', { 'data-file': f.driveId },
        h('span', { 'aria-hidden': 'true' }, iconEl('doc', 16)), ` ${f.name} `,
        h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${f.name} 빼기`, onclick: () => { removed.push(f); d.files.splice(i, 1); drawFiles(); } }, '✕')))),
      driveReady(ctx)
        ? h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'btn', id: 'notice-upload', disabled: d.files.length >= LIMITS.files, onclick: () => input.click() }, '파일 올리기'), h('span', { class: 'muted small' }, `PDF·HWP·PNG·JPG, ${LIMITS.fileMB}MB까지, ${d.files.length}/${LIMITS.files}`))
        : h('p', { class: 'warn-text' }, 'Drive 연결 설정이 없어 파일을 올릴 수 없습니다(INSTALL.md 9절). 글만 있는 공지는 올릴 수 있습니다.'));
  };
  async function addFiles(list) {
    for (const file of list) {
      if (d.files.length >= LIMITS.files) { ctx.toast(`파일은 ${LIMITS.files}개까지입니다.`, { type: 'warn' }); break; }
      const kind = fileKind(file.name);
      if (!kind) { ctx.toast(`${file.name}: PDF·HWP·PNG·JPG만 올릴 수 있습니다.`, { type: 'warn', ms: 5000 }); continue; }
      if (file.size > LIMITS.fileMB * 1024 * 1024) { ctx.toast(`${file.name}: ${LIMITS.fileMB}MB보다 큽니다.`, { type: 'warn' }); continue; }
      let blob = file;
      if (kind === 'hwp') {
        // 학습지와 같은 변환기(미리보기 후 올리기)
        const { convertWithPreview } = await import('../features/worksheet/edit.js');
        const out = await convertWithPreview(ctx, file);
        if (!out) continue;
        blob = new File([out], pdfName(file.name), { type: 'application/pdf' });
      }
      try {
        const up = await uploadPublic(ctx, blob, blob.name);
        d.files.push({ driveId: up.driveId, name: up.name || blob.name, kind: kind === 'image' ? 'image' : 'pdf', ...(kind === 'hwp' ? { from: 'hwp' } : {}) });
        localFiles.set(up.driveId, blob);
        uploadedNow.push(up.driveId);
        track(`공지 파일 올리기 ${kind}`);
      } catch (e) { ctx.reportError(e, '공지 파일 올리기'); }
      drawFiles();
    }
  }
  drawFiles();

  // 제출 서식
  const formBox = h('div', { id: 'notice-form' });
  const scanStatus = h('p', { class: 'muted small', id: 'scan-status', role: 'status' });
  async function runScan(file) {
    scanStatus.textContent = '읽는 중…';
    try {
      const { form } = await scanForm(ctx, file, { onStep: (t) => { scanStatus.textContent = t; } });
      if (!form.found) { scanStatus.textContent = '제출란을 찾지 못했습니다. 아래에서 직접 항목을 추가해 주세요.'; return; }
      if (d.form?.fields?.length && !(await ask('지금 만든 제출 항목을 AI가 찾은 것으로 바꿀까요?', { ok: '바꾸기' }))) { scanStatus.textContent = ''; return; }
      d.form = formFromScan(form);
      if (!d.title.trim() && form.title) { d.title = form.title; title.value = form.title; }
      if (form.deadline && !d.dueAt) { d.dueAt = dueFromInput(form.deadline); due.value = dueToInput(d.dueAt); }
      scanStatus.textContent = `제출 항목 ${d.form?.fields.length || 0}개를 찾았습니다. 틀린 곳은 고쳐 주세요(AI가 잘못 읽을 수 있습니다).`;
      drawForm();
    } catch (e) { scanStatus.textContent = e.message || 'AI로 읽지 못했습니다.'; if (!e.quiet) ctx.reportError(e, '서식 읽기'); }
  }
  const scanInput = h('input', { type: 'file', accept: '.pdf,.hwp,.hwpx,.png,.jpg,.jpeg', hidden: true, 'aria-label': '서식을 찾을 파일' });
  scanInput.addEventListener('change', () => { const f = scanInput.files[0]; scanInput.value = ''; if (f) runScan(f); });
  function drawForm() {
    if (!d.form) {
      formBox.replaceChildren(h('p', { class: 'muted small' }, '읽기만 하는 공지입니다. 학부모에게 회신(동의·신청·서명)을 받으려면 제출 서식을 만드세요.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', id: 'form-add', onclick: () => { d.form = { fields: [newField('agree')], signature: true }; drawForm(); } }, '＋ 제출 서식 만들기'),
          h('button', { type: 'button', class: 'btn', id: 'form-scan', onclick: () => { const f = [...localFiles.values()][0]; if (f) runScan(f); else scanInput.click(); } }, '파일에서 제출란 찾기'), scanInput),
        h('div', { class: 'row', id: 'form-templates' }, h('span', { class: 'muted small' }, '파일 없이 설문·신청 받기:'),
          ...Object.keys(TEMPLATES).map((k) => h('button', { type: 'button', class: 'btn small', 'data-template': k, onclick: () => {
            const t = fromTemplate(k);
            d.form = t.form;
            if (!d.title.trim()) { d.title = t.title; title.value = t.title; }
            drawForm();
          } }, `${k}`))),
        scanStatus);
      return;
    }
    const f = d.form;
    formBox.replaceChildren(
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'form-scan', onclick: () => { const x = [...localFiles.values()][0]; if (x) runScan(x); else scanInput.click(); } }, '파일에서 제출란 찾기'), scanInput,
        h('button', { type: 'button', class: 'btn small danger', id: 'form-remove', onclick: async () => { if (await ask('제출 서식을 없앱니다(이미 받은 제출은 남습니다).', { ok: '없애기', danger: true })) { d.form = null; drawForm(); } } }, '서식 없애기')),
      scanStatus,
      h('ol', { class: 'form-edit' }, f.fields.map((x, i) => h('li', { class: 'fe-row', 'data-i': String(i) },
        h('input', { type: 'text', class: 'fe-label', maxlength: String(LIMITS.label), value: x.label, placeholder: '항목 이름', 'aria-label': `항목 ${i + 1} 이름`, oninput: (e) => { x.label = e.target.value; } }),
        h('select', { class: 'fe-type', 'aria-label': `항목 ${i + 1} 종류`, onchange: (e) => { x.type = e.target.value; if (['choice', 'multi'].includes(x.type) && (x.options || []).length < 2) x.options = ['예', '아니오']; drawForm(); } },
          Object.entries(FIELD_TYPES).map(([v, t]) => h('option', { value: v, selected: x.type === v }, t))),
        ['choice', 'multi'].includes(x.type) ? h('input', { type: 'text', class: 'fe-options', value: (x.options || []).join(', '), placeholder: '보기를 쉼표로 (예: 참석, 불참석)', 'aria-label': `항목 ${i + 1} 보기`, oninput: (e) => { x.options = e.target.value.split(',').map((s) => s.trim()); } }) : null,
        h('label', { class: 'rf-opt' }, h('input', { type: 'checkbox', checked: x.required !== false, onchange: (e) => { x.required = e.target.checked; } }), ' 필수'),
        h('button', { type: 'button', class: 'btn small danger', 'aria-label': `항목 ${i + 1} 지우기`, onclick: () => { f.fields.splice(i, 1); drawForm(); } }, '✕')))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'field-add', disabled: f.fields.length >= LIMITS.fields, onclick: () => { f.fields.push(newField('text')); drawForm(); } }, '＋ 항목 추가'),
        h('label', { class: 'rf-opt' }, h('input', { type: 'checkbox', id: 'form-sign', checked: f.signature, onchange: (e) => { f.signature = e.target.checked; } }), ' 학부모 서명 받기(손글씨)')));
  }
  drawForm();

  const due = h('input', { type: 'date', id: 'notice-due', value: dueToInput(d.dueAt), 'aria-label': '제출 마감일', onchange: (e) => { d.dueAt = dueFromInput(e.target.value); } });
  const pub = h('input', { type: 'checkbox', id: 'notice-pub', checked: d.published, onchange: (e) => { d.published = e.target.checked; } });

  /** 잘못된 칸 바로 아래에 까닭을 보여 주고 그 칸으로 옮긴다 */
  const fail = (msg) => {
    const at = /^제목/.test(msg) ? title : /^본문/.test(msg) ? body : /^받을 학생/.test(msg) ? pick : /^파일/.test(msg) ? filesBox : formBox;
    err.textContent = msg;
    at.after(err);
    err.scrollIntoView({ block: 'center' });
    (at.matches('input, textarea') ? at : at.querySelector('input, textarea, select, button'))?.focus({ preventScroll: true });
  };
  const save = h('button', { type: 'button', class: 'btn primary big', id: 'notice-save', onclick: async () => {
    err.textContent = '';
    save.before(err);
    const form = cleanForm(d.form);
    const msg = checkNotice({ ...d, form: d.form });
    if (msg) return fail(msg);
    if (d.form && !form) return fail('제출 서식에 항목도 서명도 없습니다. 항목을 추가하거나 서식을 없애 주세요.');
    const breaking = replyCount ? breakingFormChanges(existing?.form, form) : [];
    if (breaking.length && !(await ask(`이미 ${replyCount}명이 제출했습니다. 다음 변경으로 받은 답 일부가 현황·CSV에서 빠지거나 맞지 않게 됩니다.\n- ${breaking.join('\n- ')}\n그래도 저장할까요?`, { ok: '저장', danger: true }))) return;
    const raw = d.published ? untouchedLabels(form) : [];
    if (raw.length && !(await ask(`설문 틀의 글이 그대로 남아 있습니다.\n- ${raw.join('\n- ')}\n이대로 학부모에게 공개할까요?`, { ok: '이대로 공개' }))) return;
    save.disabled = true;
    const payload = {
      title: d.title.trim(), body: d.body.trim(), audience: d.audience, sids: d.audience === 'some' ? d.sids : [], files: d.files,
      published: d.published, dueAt: form && d.dueAt ? F.Timestamp.fromDate(d.dueAt) : null, form, updatedAt: F.serverTimestamp(),
    };
    try {
      if (isNew) await F.setDoc(F.doc(db, 'notices', nid), { ...payload, createdAt: F.serverTimestamp() });
      else await F.updateDoc(F.doc(db, 'notices', nid), payload);
      saved = true;
      trashUnused(ctx, removed, nid);
      track(isNew ? '공지 만들기' : '공지 고치기');
      ctx.toast('저장했습니다.');
      go(`#/notice/${nid}`);
    } catch (e) { save.disabled = false; err.textContent = '저장하지 못했습니다. 입력을 확인하고 다시 눌러 주세요.'; ctx.reportError(e, '공지 저장'); }
  } }, '저장');

  el.append(
    h('div', { class: 'section-head' }, h('h1', {}, isNew ? '새 공지' : '공지 고치기'), h('a', { class: 'btn ghost', href: isNew ? '#/notices' : `#/notice/${nid}` }, '취소')),
    h('section', { class: 'card' },
      h('label', { class: 'rf-label', for: 'notice-title' }, '제목'), title,
      h('label', { class: 'rf-label', for: 'notice-body' }, '본문'), body,
      h('div', { class: 'rf-label' }, '받는 사람'), audience, pick),
    h('section', { class: 'card' }, h('h2', {}, '첨부 파일'), h('p', { class: 'muted small' }, '가정통신문 PDF·한글(hwp·hwpx) 파일이나 사진을 올립니다. 선생님 Google Drive의 "에듀테크 앱 학습지" 폴더에 저장됩니다.'), filesBox),
    h('section', { class: 'card' }, h('h2', {}, '제출 서식(선택)'),
      replyCount ? h('p', { class: 'warn-text small', id: 'form-warn' }, `이미 ${replyCount}명이 제출했습니다. 항목을 지우거나 보기를 바꾸면 받은 답이 맞지 않을 수 있습니다.`) : null,
      formBox,
      h('label', { class: 'rf-label', for: 'notice-due' }, '제출 마감일(그날 23:59까지)'), due),
    h('section', { class: 'card' }, h('label', { class: 'rf-opt' }, pub, ' 학부모에게 공개'), h('p', { class: 'muted small' }, '체크를 풀면 학부모 화면에 보이지 않습니다(초안). 알림은 저장 뒤 공지 화면에서 보냅니다.'), err, save));
  // 저장하지 않고 나가면 이번에 올린 파일을 Drive 휴지통으로(공지에 붙지 않은 파일이 남지 않게)
  // 탭을 닫으면 정리할 수 없으므로 먼저 묻는다
  const warn = (e) => { if (!saved && uploadedNow.length) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', warn);
  return () => {
    window.removeEventListener('beforeunload', warn);
    if (!saved) for (const fid of uploadedNow) trash(ctx, fid).catch(() => {});
  };
}

/** 다른 공지(복제본)가 쓰지 않는 파일만 Drive 휴지통으로 */
async function trashUnused(ctx, files, exceptId) {
  if (!files.length) return;
  try {
    const all = (await ctx.F.getDocs(ctx.F.collection(ctx.db, 'notices'))).docs.map((x) => ({ id: x.id, ...x.data() }));
    for (const f of files) if (!fileInUse(f.driveId, all, exceptId)) trash(ctx, f.driveId).catch(() => {});
  } catch (e) { ctx.reportError(e, '공지 파일 정리'); }
}

// ---------- 보기·현황 ----------
function showReply(row, notice) {
  const fields = notice.form?.fields || [];
  const close = () => overlay.remove();
  const overlay = h('div', { class: 'modal-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${row.number}번 제출 내용`, onclick: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: 'modal card' },
      h('h2', {}, `${row.number}번 · ${row.state}`),
      h('p', { class: 'muted small' }, `제출 ${when(row.repliedAt)}`),
      h('dl', { class: 'reply-view' }, fields.flatMap((f) => [h('dt', {}, f.label), h('dd', {}, answerText(f, row.reply?.answers?.[f.id]) || '(비어 있음)')])),
      notice.form?.signature ? h('div', {}, h('b', {}, '서명'), row.reply?.sign ? penView(row.reply.sign, `${row.number}번 서명`) : h('p', { class: 'muted small' }, '서명 없음')) : null,
      h('button', { type: 'button', class: 'btn', id: 'reply-close', onclick: close }, '닫기')));
  document.body.append(overlay);
  overlay.querySelector('#reply-close').focus();
}

async function callPush(ctx, nid, mode) {
  const res = await fetch('/api/notice-push', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify({ nid, mode }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `알림 보내기 실패 (HTTP ${res.status})`), { quiet: true });
  return out;
}

export async function noticeDetailPage(el, { id }, ctx) {
  const { F, db } = ctx;
  setTitle('공지');
  const roster = await ctx.roster();
  const head = h('section', { class: 'card', id: 'notice-head' });
  const table = h('section', { class: 'card', id: 'notice-status' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(head, table);

  let notice = null;
  let reads = {}; let replies = {}; let devices = {}; let guardians = null;
  const draw = () => {
    if (!notice) return;
    const rows = statusRows(notice, roster, reads, replies, devices, guardians);
    const sum = summarize(rows, !!notice.form);
    const mode = async (m, label, count) => {
      if (!count) return ctx.toast('보낼 대상이 없습니다.');
      if (!notice.published) return ctx.toast('공개한 뒤에 알림을 보낼 수 있습니다.', { type: 'warn' });
      if (!(await ask(`${label}에게 푸시 알림을 보냅니다(${count}명). 알림을 켜 둔 기기에만 갑니다.`, { ok: '보내기' }))) return;
      try {
        const r = await callPush(ctx, id, m);
        ctx.toast(`알림 ${r.sent}건 보냄${r.noDevice ? ` · 알림을 안 켠 학부모 ${r.noDevice}명` : ''}${r.failed ? ` · 실패 ${r.failed}건` : ''}`, { ms: 6000 });
        track(`공지 알림 ${m}`);
      } catch (e) { ctx.toast(e.message, { type: 'warn', ms: 6000 }); }
    };
    head.replaceChildren(...kids(
      h('div', { class: 'section-head' }, h('h1', {}, notice.title), h('span', { class: `badge ${notice.published ? 'st-공개' : ''}` }, notice.published ? '공개' : '비공개')),
      h('p', { class: 'muted small' }, [when(notice.createdAt), audienceText(notice), notice.form ? `제출 필요${notice.dueAt ? ` · 마감 ${dueLabel(notice.dueAt)}${isClosed(notice) ? '(지남)' : ''}` : ''}` : '읽기만', notice.lastPushAt ? `마지막 알림 ${when(notice.lastPushAt)}` : '알림 아직 안 보냄'].filter(Boolean).join(' · ')),
      notice.body ? h('p', { class: 'notice-body' }, notice.body) : null,
      (notice.files || []).length ? h('p', { class: 'muted small' }, `첨부 ${notice.files.map((f) => f.name).join(', ')}`) : null,
      h('div', { class: 'row' },
        h('a', { class: 'btn', id: 'notice-edit', href: `#/notice-edit/${id}` }, '고치기'),
        h('button', { type: 'button', class: 'btn primary', id: 'push-all', onclick: () => mode('all', '대상 학부모 모두', sum.total) }, '알림 보내기'),
        h('button', { type: 'button', class: 'btn', id: 'push-unread', onclick: () => mode('unread', '아직 안 읽은 학부모', sum.parentUnread) }, `안 읽은 ${sum.parentUnread}명에게`),
        notice.form ? h('button', { type: 'button', class: 'btn', id: 'push-missing', onclick: () => mode('unsubmitted', '아직 제출 안 한 학부모', sum.missing) }, `미제출 ${sum.missing}명에게`) : null,
        h('button', { type: 'button', class: 'btn ghost', id: 'notice-copy', onclick: () => duplicate() }, '복제'),
        h('button', { type: 'button', class: 'btn ghost', id: 'notice-csv', onclick: () => download(csvFileName('notice'), toCsv(resultRows(notice, rows))) }, '결과 CSV'),
        h('button', { type: 'button', class: 'btn ghost danger', id: 'notice-del', onclick: () => removeNotice() }, '삭제'))));
    const tl = notice.form ? tally(notice.form, Object.values(replies).filter((r) => targets(notice, roster).some((s) => s.sid === r.sid))) : [];
    table.replaceChildren(...kids(
      tl.length ? h('div', { class: 'tally', id: 'notice-tally' }, h('h2', {}, '응답 집계'), ...tl.map((t) => h('div', { class: 'tally-q' },
        h('b', {}, t.label), h('span', { class: 'muted small' }, ` (${t.total}명 응답)`),
        h('ul', {}, t.counts.map(([o, c]) => h('li', {}, h('span', { class: 'tally-opt' }, o), h('span', { class: 'tally-bar', style: `--w:${t.total ? Math.round((c / t.total) * 100) : 0}%` }), ` ${c}명`)))))) : null,
      h('h2', {}, '확인 현황'),
      h('p', { id: 'notice-sum' }, `대상 학생 ${sum.total}명(학부모 ${sum.parents}명) · 열람 ${sum.read}/${sum.total}가정`, sum.parents > sum.total ? ` · 안 읽은 학부모 ${sum.parentUnread}명` : '', notice.form ? ` · 제출 ${sum.submitted}/${sum.total}가정` : '', ` · 알림 안 켠 가정 ${sum.noDevice}곳`),
      h('div', { class: 'table-wrap' }, h('table', { class: 'roster notice-table' },
        h('thead', {}, h('tr', {}, ...['번호', '알림', '열람', '상태', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', { 'data-sid': r.sid, class: `ns-${r.state.replace(' ', '-')}` },
          h('td', {}, String(r.number)), h('td', {}, r.devices ? '알림 가능' : '–'),
          h('td', { class: 'ns-readers' }, readCell(r)),
          h('td', {}, h('span', { class: `badge st-${r.state.replace(' ', '-')}` }, r.state), r.signed ? ' (서명)' : '', r.submitter && r.submitter !== '선생님' && r.readers.length > 1 ? h('span', { class: 'muted small' }, ` (${r.submitter})`) : ''),
          h('td', {}, notice.form ? kids(
            r.reply ? h('button', { type: 'button', class: 'btn small', onclick: () => showReply(r, notice) }, '보기') : null,
            !r.reply ? h('button', { type: 'button', class: 'btn small ghost', 'data-proxy': r.sid, onclick: () => proxy(r) }, '제출 확인') : null,
            r.by === 'teacher' ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => unproxy(r) }, '취소') : null) : null))))))));
  };
  async function duplicate() {
    const ref = F.doc(F.collection(db, 'notices'));
    try {
      await F.setDoc(ref, { ...copyOf(notice), createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
      track('공지 복제');
      ctx.toast('복제했습니다(비공개). 고친 뒤 공개하세요.');
      go(`#/notice-edit/${ref.id}`);
    } catch (e) { ctx.reportError(e, '공지 복제'); }
  }
  async function proxy(r) {
    if (!(await ask(`${r.number}번 학생은 종이로 받았다는 뜻으로 '제출 확인'을 기록합니다(서명 이미지 없음).`, { ok: '기록' }))) return;
    try {
      await F.setDoc(F.doc(db, 'noticeReplies', `${id}_${r.sid}`), { nid: id, sid: r.sid, answers: {}, by: 'teacher', submittedAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
    } catch (e) { ctx.reportError(e, '제출 확인'); }
  }
  async function unproxy(r) {
    try { await F.deleteDoc(F.doc(db, 'noticeReplies', `${id}_${r.sid}`)); } catch (e) { ctx.reportError(e, '제출 확인 취소'); }
  }
  async function removeNotice() {
    if (!(await ask(`'${notice.title}' 공지를 지웁니다. 학부모의 읽음·제출·서명 기록도 함께 지워지며 되돌릴 수 없습니다. 필요하면 먼저 결과 CSV를 받으세요.`, { ok: '지우기', danger: true }))) return;
    try {
      await deleteNotice(ctx, id, notice.files);
      track('공지 삭제');
      go('#/notices');
    } catch (e) { ctx.reportError(e, '공지 삭제'); }
  }

  const byField = (snap, key) => Object.fromEntries(snap.docs.map((x) => [x.data()[key], x.data()]));
  const offs = [
    F.onSnapshot(F.doc(db, 'notices', id), (s) => {
      if (!s.exists()) { go('#/notices'); return; }
      notice = s.data(); setTitle(notice.title); draw();
    }, (e) => ctx.reportError(e, '공지 읽기')),
    F.onSnapshot(F.query(F.collection(db, 'noticeReads'), F.where('nid', '==', id)), (s) => { reads = groupReads(s.docs.map((d) => d.data())); draw(); }, (e) => ctx.reportError(e, '열람 현황')),
    F.onSnapshot(F.query(F.collection(db, 'noticeReplies'), F.where('nid', '==', id)), (s) => { replies = byField(s, 'sid'); draw(); }, (e) => ctx.reportError(e, '제출 현황')),
  ];
  F.getDocs(F.collection(db, 'pushDevices')).then((s) => { devices = Object.fromEntries(s.docs.map((x) => [x.id, x.data()])); draw(); }).catch((e) => ctx.reportError(e, '알림 기기 수'));
  loadParentCodes(ctx).then((c) => { guardians = guardiansFrom(c); draw(); }).catch((e) => ctx.reportError(e, '보호자 목록'));
  return () => offs.forEach((o) => o());
}
