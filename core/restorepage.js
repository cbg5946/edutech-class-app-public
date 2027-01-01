// 백업 파일로 복원 #/restore (교사). STAGE27.md.
// 순서: 파일 고르기(검사) → 미리보기(쓰지 않고 비교) → 지금 자료 먼저 백업 → 두 번 확인 → 복원.
// 복원은 서버가 한 묶음씩 쓴다. 중간에 끊겨도 같은 파일로 "비어 있는 것만 채우기"를 다시 하면 이어진다(이미 쓴 것은 건드리지 않는다).
import { h, kids, setTitle } from './ui.js';
import { track } from './errors.js';
import { ask, askText } from './ask.js';
import { confirmPin, pinReady } from './lock.js';
import { getSettings as notesSettings } from '../features/notes/data.js';
import { parseBackup, summarize, labelOf, willWrite, appWarning, NEVER_BACKED_UP, SENSITIVE_LABELS } from './backupmodel.js';
import { makeFullBackup, backupFileName, downloadJson, sendRestore, pickApp } from './fullbackup.js';

export const RESTORE_WORD = '복원';
const NEVER_LINES = [...new Set(Object.values(NEVER_BACKED_UP))];

/** 지금 자료를 전부 받아 JSON 파일로 내려받는다. 민감한 자료(출결·누가기록·교우 조사)는 따로 묻고, 누가기록 잠금(PIN)이 있으면 확인한다. 취소하면 null */
export async function fullBackupFlow(ctx, { onProgress = () => {}, askSensitive = true } = {}) {
  let sensitive = false;
  if (askSensitive) {
    sensitive = await ask(`${Object.values(SENSITIVE_LABELS).slice(0, 3).join('·')} 등 학생의 민감한 기록까지 파일에 넣을까요? 넣으면 이 파일은 다른 사람이 볼 수 없는 곳에 보관해야 합니다. 넣지 않으면 복원해도 그 기록은 돌아오지 않습니다.`, { ok: '넣기', cancel: '넣지 않기' });
  }
  if (sensitive) {
    const nset = await notesSettings(ctx);
    if (nset.pinGate) {
      if (!(await pinReady(ctx))) { ctx.toast('누가기록 잠금(PIN)이 아직 없어 민감한 자료는 넣지 않았습니다. 설정의 "화면 잠금"에서 PIN을 정하세요.', { type: 'warn', ms: 6000 }); sensitive = false; }
      else if (!(await confirmPin(ctx, '민감한 자료를 내려받으려면 PIN을 입력하세요'))) return null;
    }
  }
  const file = await makeFullBackup(ctx, { sensitive, onProgress });
  const text = JSON.stringify(file);
  downloadJson(backupFileName(), text);
  track(`전체 백업 JSON ${Object.keys(file.cols).length}종`);
  return { file, text, sensitive };
}

const fmtDate = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export async function restorePage(el, _p, ctx) {
  setTitle('백업 파일로 복원');
  let file = null; let rows = null; let mode = 'fill'; let safety = false; let busy = false; let status = ''; let result = null; let problem = ''; let fileName = '';
  let nowApp = {};
  try { const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings', 'app')); nowApp = pickApp(s.exists() ? s.data() : {}); } catch { /* 경고만 못 보인다 */ }
  const box = h('div', { id: 'restore' });
  el.append(box);

  async function pick(input) {
    const f = input.files?.[0];
    file = null; rows = null; safety = false; result = null; problem = ''; status = '';
    if (f) {
      fileName = f.name;
      try {
        const r = await parseBackup(await f.text());
        if (r.ok) file = r.file; else problem = r.error;
      } catch { problem = '파일을 읽지 못했습니다.'; }
    }
    draw();
  }

  async function preview() {
    busy = true; status = '지금 자료와 비교하는 중…'; draw();
    try {
      rows = await sendRestore(ctx, file, { mode, dry: true, onProgress: (d, t) => { status = `지금 자료와 비교하는 중… ${d}/${t}`; draw(); } });
      status = '';
    } catch (e) { rows = null; status = ''; problem = e.message; if (!e.quiet) ctx.reportError(e, '복원 미리보기'); }
    busy = false; draw();
  }

  async function backupNow() {
    busy = true; status = '지금 자료를 백업하는 중…'; draw();
    try {
      const r = await fullBackupFlow(ctx, { askSensitive: file.sensitive, onProgress: (d, t) => { status = `지금 자료를 백업하는 중… ${d}/${t}`; draw(); } });
      if (r) { safety = true; status = '지금 자료의 백업을 받았습니다. 파일을 잘 보관하세요.'; } else status = '';
    } catch (e) { status = ''; problem = e.message; if (!e.quiet) ctx.reportError(e, '복원 전 백업'); }
    busy = false; draw();
  }

  async function go() {
    const n = willWrite(rows, mode);
    if (!(await ask(`${n}개 문서를 지금 자료에 되살립니다.\n방식: ${mode === 'fill' ? '비어 있는 것만 채우기(지금 있는 문서는 그대로)' : `덮어쓰기(지금 자료와 다른 ${rows.reduce((a, r) => a + r.differ, 0)}개도 파일 내용으로 바뀝니다)`}. 파일: ${fileName}(${fmtDate(file.createdAt)}에 만듦). 계속할까요?`, { ok: '계속', danger: mode === 'overwrite' }))) return;
    const word = await askText(`마지막 확인입니다. 복원은 되돌릴 수 없습니다(지금 자료는 방금 받은 백업 파일로 다시 복원할 수 있습니다). 확인 칸에 '${RESTORE_WORD}'를 적어 주세요.`, { ok: '복원하기', danger: true });
    if (word == null) return;
    if (word.trim() !== RESTORE_WORD) { ctx.toast(`'${RESTORE_WORD}'를 정확히 적어 주세요. 복원하지 않았습니다.`, { type: 'warn' }); return; }
    busy = true; draw();
    try {
      const done = await sendRestore(ctx, file, { mode, dry: false, onProgress: (d, t) => { status = `복원하는 중… ${d}/${t}`; draw(); } });
      result = { written: done.reduce((a, r) => a + r.new + (mode === 'overwrite' ? r.differ : 0), 0), skipped: done.reduce((a, r) => a + r.same + (mode === 'fill' ? r.differ : 0), 0) };
      track(`백업 복원 ${result.written}개(${mode})`);
      status = '';
      ctx.toast('복원을 마쳤습니다.', { ms: 5000 });
    } catch (e) {
      status = `복원이 중간에 멈췄습니다: ${e.message} 이미 쓴 문서는 그대로입니다. 같은 파일로 "비어 있는 것만 채우기"를 다시 하면 이어서 채워집니다. 처음 상태로 돌리려면 방금 받은 지금 자료 백업으로 복원하세요.`;
      if (!e.quiet) ctx.reportError(e, '백업 복원');
    }
    busy = false; rows = null; draw();
  }

  function draw() {
    const warn = file ? appWarning(file.app, nowApp) : '';
    const sum = file ? summarize(file) : [];
    const diffCount = rows ? rows.reduce((a, r) => a + r.differ, 0) : 0;
    const ready = rows && safety && !busy;
    box.replaceChildren(...kids(
      h('section', { class: 'card', id: 'rs-pick' }, h('h2', {}, '① 백업 파일 고르기'),
        h('p', { class: 'muted' }, '학기 말 정리에서 받은 "전체 백업(JSON)" 파일을 고릅니다. 엑셀용 CSV로는 복원할 수 없습니다. 다른 학급·다른 앱의 파일, 깨지거나 고쳐진 파일은 거절합니다.'),
        h('input', { type: 'file', id: 'rs-file', accept: '.json,application/json', 'aria-label': '백업 파일 고르기', disabled: busy, onchange: (e) => pick(e.currentTarget) }),
        problem ? h('p', { class: 'warn-text', id: 'rs-problem', role: 'alert' }, problem) : null,
        file ? h('div', { id: 'rs-info' },
          h('p', {}, `만든 날: ${fmtDate(file.createdAt)} · 학급: ${[file.app?.className, file.app?.year && `${file.app.year}년`].filter(Boolean).join(' ') || '(정보 없음)'} · 민감한 기록: ${file.sensitive ? '들어 있음' : '없음'}`),
          warn ? h('p', { class: 'warn-text', id: 'rs-warn' }, warn) : null,
          h('div', { class: 'table-wrap' }, h('table', { class: 'roster small', id: 'rs-sum' }, h('thead', {}, h('tr', {}, h('th', {}, '항목'), h('th', {}, '문서 수'))),
            h('tbody', {}, sum.map((r) => h('tr', { 'data-path': r.path }, h('td', {}, r.label), h('td', {}, r.count))))))) : null),
      file ? h('section', { class: 'card', id: 'rs-step2' }, h('h2', {}, '② 복원 방식과 미리보기'),
        h('div', { class: 'col' },
          h('p', {}, h('label', { class: 'small' }, h('input', { type: 'radio', name: 'rs-mode', id: 'rs-mode-fill', checked: mode === 'fill', disabled: busy, onchange: () => { mode = 'fill'; rows = null; draw(); } }),
            ' 비어 있는 것만 채우기(권장): 지금 있는 문서는 그대로 두고, 없는 문서만 되살립니다.')),
          h('p', {}, h('label', { class: 'small' }, h('input', { type: 'radio', name: 'rs-mode', id: 'rs-mode-over', checked: mode === 'overwrite', disabled: busy, onchange: () => { mode = 'overwrite'; rows = null; draw(); } }),
            ' 덮어쓰기: 지금 자료와 내용이 다른 문서도 파일 내용으로 바꿉니다. 그 뒤에 고친 내용은 사라집니다.'))),
        h('button', { type: 'button', class: 'btn', id: 'rs-preview-btn', disabled: busy, onclick: preview }, rows ? '미리보기 다시 하기' : '미리보기(아직 아무것도 바꾸지 않습니다)'),
        rows ? h('div', { id: 'rs-preview' },
          h('div', { class: 'table-wrap' }, h('table', { class: 'roster small', id: 'rs-table' }, h('thead', {}, h('tr', {}, ['항목', '새로 채움', '이미 같음', '내용이 다름'].map((t) => h('th', {}, t)))),
            h('tbody', {}, rows.map((r) => h('tr', { 'data-path': r.path }, h('td', {}, labelOf(r.path)), h('td', {}, r.new), h('td', {}, r.same), h('td', {}, r.differ)))))),
          h('p', { id: 'rs-will' }, `쓰는 문서: ${willWrite(rows, mode)}개.${diffCount ? (mode === 'fill' ? ` 지금 자료와 내용이 다른 ${diffCount}개는 건드리지 않습니다.` : ` 이 중 ${diffCount}개는 지금 내용을 파일 내용으로 바꿉니다.`) : ''}`)) : null) : null,
      file ? h('section', { class: 'card', id: 'rs-step3' }, h('h2', {}, '③ 지금 자료 먼저 백업'),
        h('p', { class: 'muted small' }, '복원이 잘못되었을 때 되돌릴 수 있게, 지금 자료를 먼저 받아 둡니다. 받아야 복원 버튼이 켜집니다.'),
        h('button', { type: 'button', class: 'btn', id: 'rs-safety-btn', disabled: busy, onclick: backupNow }, safety ? '다시 백업하기' : '지금 자료 백업 받기'),
        safety ? h('span', { class: 'small', id: 'rs-safety-ok' }, ' 백업을 받았습니다.') : null) : null,
      file ? h('section', { class: 'card', id: 'rs-step4' }, h('h2', {}, '④ 복원'),
        !rows ? h('p', { class: 'warn-text small' }, '②의 미리보기를 먼저 해 주세요.') : null,
        rows && !safety ? h('p', { class: 'warn-text small' }, '③의 지금 자료 백업을 먼저 받아 주세요.') : null,
        h('button', { type: 'button', class: `btn ${mode === 'overwrite' ? 'danger' : 'primary'}`, id: 'rs-go', disabled: !ready || willWrite(rows, mode) === 0, onclick: go }, rows && willWrite(rows, mode) === 0 ? '되살릴 것이 없습니다' : '복원하기'),
        h('p', { class: 'muted small', id: 'rs-status', role: 'status' }, status)) : h('p', { class: 'muted small', id: 'rs-status', role: 'status' }, status),
      result ? h('section', { class: 'card', id: 'rs-after' }, h('h2', {}, '복원을 마쳤습니다'),
        h('p', {}, `${result.written}개 문서를 되살렸고, ${result.skipped}개는 이미 있어서 그대로 두었습니다.`),
        h('p', { class: 'small' }, '이어서 할 일'),
        h('ul', { class: 'small' },
          h('li', {}, '학생 로그인이 안 되면 학생 명단에서 비밀번호를 다시 발급하세요. 학부모 코드는 다시 발급해야 합니다.'),
          h('li', {}, '보호자 동의는 보호자가 직접 다시 해야 합니다.'),
          h('li', {}, '학생·학부모 접속이 닫혀 있으면 설정에서 직접 여세요(복원은 접속 설정을 바꾸지 않습니다).'),
          h('li', {}, '학습지 첨부 파일과 사진은 Drive에 있습니다. 초기화로 휴지통에 간 파일은 30일 안에 Drive에서 되살리세요.'),
          h('li', {}, '점수판 점수·경품뽑기 기록은 백업에 없습니다(이 기기에만 저장됩니다).'))) : null,
      h('section', { class: 'card', id: 'rs-never' }, h('h2', {}, '복원되지 않는 것'),
        h('p', { class: 'muted small' }, '보안·개인정보 때문에 백업 파일에 넣지 않고, 복원해도 되살아나지 않습니다.'),
        h('ul', { class: 'small' }, NEVER_LINES.map((t) => h('li', {}, t)), h('li', {}, '학습지 첨부 파일·사진(Drive에 있고, 파일에는 Drive 파일 ID만 들어갑니다)'), h('li', {}, '점수판 점수·경품뽑기 기록(이 기기에만 저장)')))));
  }
  draw();
}
