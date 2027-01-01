// 학습지 만들기·고치기 #/ws/{wid}/edit (교사)
// 제목·안내문·마감 시각, 자료 파일(Drive 올리기, HWP·HWPX는 PDF로 변환), 문항(객관식·단답형·서술형), 공개·마감
import { iconEl } from '../../core/icons.js';
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { uploadPublic, trash, driveReady } from '../../core/drive.js';
import { getWorksheet, getKey, saveWorksheet, patchWorksheet, deleteWorksheet } from './data.js';
import { penAllowed, toPairs, scored } from './model.js';
import { splitIntoSubs, LIMITS, TYPES, MATCH, LEFT_MARKS, RIGHT_MARKS, numberLabels, newQuestion, validate, compactChoices, compactMatch, toLocalInput, fromLocalInput, wsState, fileKind, pdfName, previewUrl, dueLabel } from './model.js';
import { maxScore } from '../../core/grading.js';
import { ask } from '../../core/ask.js';
import { fold, foldBar } from '../../core/fold.js';

const copyQ = (q) => ({ ...q, choices: q.choices ? [...q.choices] : undefined, left: q.left ? [...q.left] : undefined, right: q.right ? [...q.right] : undefined });

export async function worksheetEditPage(el, { id }, ctx) {
  setTitle('학습지 편집');
  let ws;
  let key;
  try { [ws, key] = await Promise.all([getWorksheet(ctx, id), getKey(ctx, id)]); } catch (e) { return ctx.reportError(e, '학습지 불러오기'); }
  if (!ws) {
    el.append(h('section', { class: 'card' }, h('h2', {}, '없는 학습지입니다'), h('a', { class: 'btn', href: '#/ws' }, '학습지 목록으로')));
    return;
  }
  // 편집 중인 사본
  const draft = {
    title: ws.title, intro: ws.intro || '', dueAt: ws.dueAt?.toDate?.() || null,
    files: [...(ws.files || [])], questions: (ws.questions || []).map(copyQ),
  };
  const dkey = JSON.parse(JSON.stringify(key || {}));
  let dirty = false;
  let publishErrs = [];   // 공개를 눌렀을 때 막힌 까닭(고칠 때까지 공개 버튼 아래에 남긴다)
  const markDirty = () => { if (publishErrs.length) { publishErrs = []; el.querySelector('#ws-publish-errors')?.remove(); } dirty = true; saveState.textContent = '저장 안 됨'; saveState.className = 'warn-text'; };

  const head = h('section', { class: 'card ws-head' });
  const filesBox = h('section', { class: 'card', id: 'ws-files' });
  const qBox = h('div', { id: 'ws-questions' });
  const saveState = h('span', { class: 'muted small' }, '저장됨');
  const saveBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => save() }, '저장');
  const bar = h('div', { class: 'ws-savebar' }, saveState, saveBtn);
  el.append(head, filesBox, h('section', { class: 'card' },
    h('div', { class: 'section-head' }, h('h2', {}, '문항'),
      h('div', { class: 'row' }, h('span', { class: 'muted small', id: 'ws-total' }),
        h('button', { type: 'button', class: 'btn', id: 'key-import', onclick: () => keyImport() }, '정답지로 채우기'))), qBox,
    h('div', { class: 'row add-q' }, ...Object.entries(TYPES).map(([t, label]) =>
      h('button', { type: 'button', class: 'btn', onclick: () => addQuestion(t) }, `＋ ${label}`)))), bar);

  // ----- 머리: 제목·안내·마감·공개 -----
  function drawHead() {
    const state = wsState(ws);
    const title = h('input', { type: 'text', value: draft.title, maxlength: String(LIMITS.title), 'aria-label': '학습지 제목' });
    title.addEventListener('input', () => { draft.title = title.value; markDirty(); });
    const intro = h('textarea', { rows: '3', maxlength: String(LIMITS.intro), placeholder: '학생에게 보일 안내 (선택)', 'aria-label': '안내문' });
    intro.value = draft.intro;
    intro.addEventListener('input', () => { draft.intro = intro.value; markDirty(); });
    const due = h('input', { type: 'datetime-local', value: toLocalInput(draft.dueAt), 'aria-label': '마감 시각' });
    due.addEventListener('change', () => { draft.dueAt = fromLocalInput(due.value); markDirty(); });
    head.replaceChildren(...kids(
      h('div', { class: 'section-head' },
        h('h2', {}, '학습지 편집 ', h('span', { class: `badge st-${state}` }, state)),
        h('div', { class: 'row' },
          ws.published ? h('a', { class: 'btn ghost', href: `#/ws/${id}/results` }, '제출·채점') : null)),
      h('label', { class: 'block' }, '제목', title),
      h('label', { class: 'block' }, '안내문', intro),
      h('div', { class: 'row wrap' },
        h('label', {}, '마감 ', due),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { draft.dueAt = null; due.value = ''; markDirty(); } }, '마감 시각 없음')),
      h('div', { class: 'row wrap publish-row' },
        h('button', { type: 'button', class: `btn public-switch${ws.published ? '' : ' primary'}`, onclick: () => togglePublish() }, ws.published ? '공개 끄기' : '학생에게 공개하기'),
        ws.published ? h('button', { type: 'button', class: 'btn', onclick: () => toggleClosed() }, ws.closed ? '마감 풀기' : '지금 마감') : null,
        h('button', { type: 'button', class: 'btn danger ghost', onclick: () => remove() }, '학습지 삭제')),
      publishErrs.length ? h('div', { class: 'warn-box', id: 'ws-publish-errors', role: 'alert' }, h('b', {}, '공개하려면 먼저 고칠 것'), h('ul', {}, publishErrs.map((x) => h('li', {}, x)))) : null,
      ws.published && ws.dueAt ? h('p', { class: 'muted small' }, dueLabel(ws.dueAt)) : null));
  }

  // ----- 자료 파일 -----
  function drawFiles() {
    const input = h('input', { type: 'file', accept: '.pdf,.hwp,.hwpx', multiple: true, hidden: true, 'aria-label': '자료 파일 고르기' });
    input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; addFiles(list); });
    const ready = driveReady(ctx);
    filesBox.replaceChildren(
      h('div', { class: 'section-head' }, h('h2', {}, '자료 파일'), h('span', { class: 'muted small' }, `${draft.files.length} / ${LIMITS.files}`)),
      h('p', { class: 'muted small' }, '문제가 담긴 파일을 올립니다. PDF·HWP·HWPX를 올리면 선생님 Google Drive의 "에듀테크 앱 학습지" 폴더에 저장되고 학생 화면에 PDF로 보입니다. HWP·HWPX는 PDF로 바꿔 올립니다.'),
      !draft.files.length && !draft.questions.some((q) => q.type !== 'group' && String(q.prompt || '').trim()) ? h('p', { class: 'warn-text', id: 'ws-file-need' }, '자료 파일이 아직 없습니다. 자료 파일이 있어야 학생에게 공개할 수 있습니다.') : null,
      h('ul', { class: 'ws-files' }, draft.files.map((f, i) => h('li', { 'data-file': f.driveId },
        h('span', { 'aria-hidden': 'true' }, iconEl('doc', 16)), h('a', { href: previewUrl(f.driveId), target: '_blank', rel: 'noopener noreferrer' }, f.name),
        f.from && f.from !== 'pdf' ? h('span', { class: 'muted small' }, `(${f.from.toUpperCase()}에서 변환)`) : null,
        h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${f.name} 빼기`, onclick: () => removeFile(i) }, '✕')))),
      ready
        ? h('div', { class: 'row' }, input,
          h('button', { type: 'button', class: 'btn', id: 'ws-upload', disabled: draft.files.length >= LIMITS.files, onclick: () => input.click() }, '자료 올리기'),
          draft.files.length ? h('a', { class: 'btn ghost small', href: previewUrl(draft.files[0].driveId), target: '_blank', rel: 'noopener noreferrer' }, '시크릿 창에서 열어 보기 ↗') : null)
        : h('p', { class: 'warn-text' }, 'Drive 연결 설정이 아직 없습니다. INSTALL.md 9절대로 GOOGLE_OAUTH_CLIENT_ID를 넣고 다시 배포하면 올릴 수 있습니다.'));
  }

  async function addFiles(list) {
    for (const file of list) {
      if (draft.files.length >= LIMITS.files) { ctx.toast(`자료 파일은 ${LIMITS.files}개까지입니다.`, { type: 'warn' }); break; }
      const kind = fileKind(file.name);
      if (!kind) { ctx.toast(`${file.name}: PDF·HWP·HWPX만 올릴 수 있습니다.`, { type: 'warn' }); continue; }
      if (file.size > LIMITS.fileMB * 1024 * 1024) { ctx.toast(`${file.name}: ${LIMITS.fileMB}MB보다 큽니다.`, { type: 'warn' }); continue; }
      let blob = file;
      let name = file.name;
      if (kind !== 'pdf') {
        const out = await convertWithPreview(ctx, file);
        if (!out) continue;
        blob = out;
        name = pdfName(file.name);
      }
      const busy = ctx.toast(`${name} 올리는 중…`, { ms: 60000 });
      try {
        const up = await uploadPublic(ctx, blob, name);
        draft.files.push({ driveId: up.driveId, name: up.name || name, kind: 'pdf', from: kind });
        track(`자료 올리기 ${kind}`);
        await persist({ quiet: true });   // 올린 파일이 학습지에서 빠지지 않게 바로 저장
        ctx.toast(`${name} 올림`);
      } catch (e) { ctx.reportError(e, '자료 올리기'); } finally { busy?.remove?.(); }
      drawFiles();
    }
  }

  async function removeFile(i) {
    const f = draft.files[i];
    if (!(await ask(`'${f.name}'을(를) 학습지에서 뺄까요? Google Drive에서도 휴지통으로 갑니다.`, { ok: '빼기', danger: true }))) return;
    draft.files.splice(i, 1);
    try { await persist({ quiet: true }); } catch (e) { return ctx.reportError(e, '자료 빼기'); }
    trash(ctx, f.driveId).catch((e) => ctx.reportError(e, 'Drive 휴지통'));
    drawFiles();
  }

  // ----- 문항 -----
  function addQuestion(type) {
    if (draft.questions.length >= LIMITS.questions) return ctx.toast(`문항은 ${LIMITS.questions}개까지입니다.`, { type: 'warn' });
    const { q, key: k } = newQuestion(type, draft.questions.map((x) => x.id));
    draft.questions.push(q);
    dkey[q.id] = k;
    openQs.add(q.id);
    markDirty();
    drawQuestions();
  }

  const labelsNow = () => numberLabels(draft.questions);
  /** 이 문항을 큰 문항 + 소문항 n개로 바꾼다(같은 종류, 배점은 나눔, 정답은 새로 적는다) */
  async function splitQ(i, n = 2) {
    const q = draft.questions[i];
    if (draft.questions.length - 1 + n + 1 > LIMITS.questions) return ctx.toast(`문항은 ${LIMITS.questions}개까지입니다.`, { type: 'warn' });
    if (!(await ask(`이 문항을 큰 문항과 소문항 (1)~(${n})로 나눕니다. 적어 둔 정답은 새로 적어야 합니다.`))) return;
    const made = splitIntoSubs(q, n, draft.questions.map((x) => x.id));
    draft.questions.splice(i, 1, ...made.map((m) => m.q));
    delete dkey[q.id];
    for (const m of made) { dkey[m.q.id] = m.key; openQs.add(m.q.id); }
    markDirty(); drawQuestions();
  }
  /** 큰 문항 i 아래 마지막 소문항 뒤에 소문항 하나 더 */
  function addSub(i, type) {
    if (draft.questions.length >= LIMITS.questions) return ctx.toast(`문항은 ${LIMITS.questions}개까지입니다.`, { type: 'warn' });
    let at = i + 1;
    while (draft.questions[at]?.sub) at += 1;
    const { q, key: k } = newQuestion(type, draft.questions.map((x) => x.id));
    q.sub = true;
    draft.questions.splice(at, 0, q);
    dkey[q.id] = k;
    openQs.add(q.id);
    markDirty(); drawQuestions();
  }

  function moveQ(i, d) {
    const j = i + d;
    if (j < 0 || j >= draft.questions.length) return;
    [draft.questions[i], draft.questions[j]] = [draft.questions[j], draft.questions[i]];
    markDirty(); drawQuestions();
  }
  function dupQ(i) {
    if (draft.questions.length >= LIMITS.questions) return;
    const src = draft.questions[i];
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = newQuestion(src.type, draft.questions.map((x) => x.id)).q.id;
    draft.questions.splice(i + 1, 0, copy);
    dkey[copy.id] = JSON.parse(JSON.stringify(dkey[src.id] || {}));
    openQs.add(copy.id);
    markDirty(); drawQuestions();
  }
  async function delQ(i) {
    const q = draft.questions[i];
    const k = dkey[q.id] || {};
    const filled = String(q.prompt || '').trim() || (k.answer && k.answer.length) || (k.pairs && k.pairs.length) || String(k.note || '').trim();
    if (filled && !(await ask(`${labelsNow()[q.id]}번 문항과 정답을 지웁니다.`, { ok: '지우기', danger: true }))) return;
    draft.questions.splice(i, 1);
    delete dkey[q.id];
    markDirty(); drawQuestions();
  }

  function questionEl(q, i, labels) {
    const k = (dkey[q.id] ||= {});
    const n = draft.questions.length;
    const L = labels[q.id];
    const prev = draft.questions[i - 1];
    if (q.type === 'group') return groupEl(q, i, L, n);
    const points = h('input', { type: 'number', min: '0', max: '100', step: '0.5', value: String(q.points ?? 1), class: 'points', 'aria-label': `${L}번 배점` });
    points.addEventListener('input', () => { q.points = Number(points.value); markDirty(); drawTotal(); });
    let body;
    if (q.type === 'choice') {
      k.answer ||= [];
      const list = h('ol', { class: 'choices' });
      const drawChoices = () => {
        list.replaceChildren(...q.choices.map((c, ci) => {
          const inp = h('input', { type: 'text', value: c, placeholder: `${ci + 1}번 (보기 글은 선택)`, 'aria-label': `${L}번 보기 ${ci + 1}` });
          inp.addEventListener('input', () => { q.choices[ci] = inp.value; markDirty(); });
          const ok = h('input', { type: 'checkbox', checked: k.answer.includes(ci), 'aria-label': `${L}번 보기 ${ci + 1} 정답` });
          ok.addEventListener('change', () => {
            k.answer = ok.checked ? [...new Set([...k.answer, ci])].sort((a, b) => a - b) : k.answer.filter((x) => x !== ci);
            markDirty();
          });
          return h('li', {}, inp, h('label', { class: 'ok' }, ok, '정답'),
            h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${L}번 보기 ${ci + 1} 지우기`, disabled: q.choices.length <= LIMITS.choicesMin, onclick: () => {
              q.choices.splice(ci, 1);
              k.answer = k.answer.filter((x) => x !== ci).map((x) => (x > ci ? x - 1 : x));
              markDirty(); drawChoices();
            } }, '✕'));
        }));
      };
      drawChoices();
      const shuffle = h('input', { type: 'checkbox', checked: !!q.shuffle, 'aria-label': `${L}번 보기 섞기`, title: '보기 글을 모두 적어야 섞입니다' });
      shuffle.addEventListener('change', () => { q.shuffle = shuffle.checked; markDirty(); });
      body = h('div', {}, list, h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn small', disabled: q.choices.length >= LIMITS.choicesMax, onclick: () => { if (q.choices.length >= LIMITS.choicesMax) return ctx.toast(`보기는 ${LIMITS.choicesMax}개까지입니다.`, { type: 'warn' }); q.choices.push(''); markDirty(); drawChoices(); } }, '＋ 보기'),
        h('label', { class: 'small' }, shuffle, ' 학생마다 보기 순서 섞기(보기 글을 모두 적은 경우만)'),
        h('span', { class: 'muted small' }, '정답을 여러 개 고르면 "모두 고르기" 문제가 됩니다.')));
    } else if (q.type === 'short') {
      const ans = h('input', { type: 'text', value: k.answer || '', placeholder: '정답', 'aria-label': `${L}번 정답` });
      ans.addEventListener('input', () => { k.answer = ans.value; markDirty(); });
      const alt = h('input', { type: 'text', value: (k.alternatives || []).join(', '), placeholder: '허용 답 (쉼표로 나눔, 선택)', 'aria-label': `${L}번 허용 답` });
      alt.addEventListener('input', () => { k.alternatives = alt.value.split(',').map((x) => x.trim()).filter(Boolean); markDirty(); });
      body = h('div', {}, h('div', { class: 'row wrap' }, ans, alt),
        h('p', { class: 'muted small' }, '띄어쓰기·대소문자·앞뒤 문장부호는 무시하고 비교합니다.'));
    } else if (q.type === 'match') {
      body = matchEditor(q, k, L);
    } else {
      const max = h('input', { type: 'number', min: '10', max: String(LIMITS.essayMax), value: String(q.maxLength || 500), 'aria-label': `${L}번 글자 수 상한` });
      max.addEventListener('input', () => { q.maxLength = Math.min(Math.max(Number(max.value) || 500, 10), LIMITS.essayMax); markDirty(); });
      // 채점 기준(note)·모범 답안(model): answerKeys에 있어 학생은 못 읽는다. AI 채점 제안에 쓴다.
      const note = h('textarea', { rows: '3', maxlength: String(LIMITS.rubric), placeholder: '예) 3점: 원인 2가지와 근거를 모두 씀\n2점: 원인 2가지, 근거 없음\n1점: 원인 1가지\n0점: 관계없는 답', 'aria-label': `${L}번 채점 기준` });
      note.value = k.note || '';
      note.addEventListener('input', () => { k.note = note.value; markDirty(); });
      const model = h('textarea', { rows: '2', maxlength: String(LIMITS.rubric), placeholder: '모범 답안 (선택)', 'aria-label': `${L}번 모범 답안` });
      model.value = k.model || '';
      model.addEventListener('input', () => { k.model = model.value; markDirty(); });
      body = h('div', {}, h('label', { class: 'small' }, '글자 수 상한 ', max),
        h('label', { class: 'block small' }, '채점 기준 (선생님만 봄, 점수별 조건을 줄마다)', note),
        h('label', { class: 'block small' }, '모범 답안', model),
        h('p', { class: 'muted small' }, '채점 기준을 적어 두면 "제출·채점"에서 AI 채점 제안을 받을 수 있습니다. 점수는 선생님이 확인하고 적용해야 정해집니다.'));
    }
    const penBox = q.type === 'short' || q.type === 'essay' ? h('label', { class: 'small' },
      h('input', { type: 'checkbox', checked: penAllowed(q), 'aria-label': `${L}번 펜 허용`, onchange: (e) => {
        if (q.type === 'essay') { if (e.target.checked) delete q.pen; else q.pen = false; } else if (e.target.checked) q.pen = true; else delete q.pen;
        markDirty();
      } }), q.type === 'short' ? ' 펜으로 쓰기 허용 (AI가 글씨를 읽고 선생님이 확인)' : ' 펜으로 쓰기 허용') : null;
    return h('div', { class: `card q-card${q.sub ? ' q-sub' : ''}`, 'data-q': q.id },
      h('div', { class: 'q-head' },
        h('b', {}, `${L}번`), h('span', { class: 'badge' }, TYPES[q.type]),
        h('label', { class: 'small' }, '배점 ', points, '점'),
        h('span', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 위로`, disabled: i === 0, onclick: () => moveQ(i, -1) }, '▲'),
          h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 아래로`, disabled: i === n - 1, onclick: () => moveQ(i, 1) }, '▼'),
          h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 복제`, onclick: () => dupQ(i) }, '복제'),
          q.sub ? null : h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 (1)(2) 나누기`, title: '(1), (2)처럼 작은 문제로 나눔', onclick: () => splitQ(i) }, '(1)(2) 나누기'),
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${L}번 삭제`, onclick: () => delQ(i) }, '삭제'))),
      body, penBox,
      prev && (prev.type === 'group' || prev.sub) || q.sub ? h('label', { class: 'small block' },
        h('input', { type: 'checkbox', checked: !!q.sub, 'aria-label': `${L}번 소문항`, onchange: (e) => { if (e.target.checked) q.sub = true; else delete q.sub; markDirty(); drawQuestions(); } }),
        ' 위 큰 문항의 소문항') : null);
  }

  function groupEl(q, i, L, n) {
    const prompt = h('textarea', { rows: '4', placeholder: '큰 문항의 지문·공통 문제 (아래 문항에서 "소문항"을 체크하면 (1), (2)가 됩니다)', 'aria-label': `${L}번 큰 문항 지문` });
    prompt.value = q.prompt || '';
    prompt.addEventListener('input', () => { q.prompt = prompt.value; markDirty(); });
    return h('div', { class: 'card q-card q-group', 'data-q': q.id },
      h('div', { class: 'q-head' }, h('b', {}, `${L}번`), h('span', { class: 'badge' }, TYPES.group),
        h('span', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 위로`, disabled: i === 0, onclick: () => moveQ(i, -1) }, '▲'),
          h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 아래로`, disabled: i === n - 1, onclick: () => moveQ(i, 1) }, '▼'),
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${L}번 삭제`, onclick: () => delQ(i) }, '삭제'))),
      prompt,
      h('div', { class: 'row wrap small' }, '소문항 추가: ',
        ...['short', 'essay', 'choice', 'match'].map((t) => h('button', { type: 'button', class: 'btn small', 'aria-label': `${L}번 아래에 소문항 ${TYPES[t]} 추가`, onclick: () => addSub(i, t) }, `＋ ${TYPES[t]}`))));
  }

  /** 선 잇기 편집: 왼쪽 항목마다 짝(오른쪽 번호)을 고른다 */
  function matchEditor(q, k, L) {
    k.pairs = toPairs(k.pairs);   // 저장할 때 compactMatch가 글자 형식으로 바꾼다
    const box = h('div', { class: 'match-edit' });
    const draw = () => {
      const partner = (li) => k.pairs.find((p) => p[0] === li)?.[1];
      const side = (name, list, marks, withPair) => h('div', { class: 'match-col' },
        h('b', { class: 'small' }, name === 'left' ? '왼쪽' : '오른쪽'),
        list.map((c, ci) => {
          const inp = h('input', { type: 'text', value: c, placeholder: `${marks[ci]}`, 'aria-label': `${L}번 ${name === 'left' ? '왼쪽' : '오른쪽'} ${ci + 1}` });
          inp.addEventListener('input', () => { list[ci] = inp.value; markDirty(); });
          const sel = withPair ? h('select', { 'aria-label': `${L}번 왼쪽 ${ci + 1} 짝` }, h('option', { value: '' }, '짝 없음'),
            q.right.map((_, ri) => h('option', { value: String(ri), selected: partner(ci) === ri }, RIGHT_MARKS[ri]))) : null;
          sel?.addEventListener('change', () => {
            k.pairs = k.pairs.filter((p) => p[0] !== ci);
            if (sel.value !== '') k.pairs.push([ci, Number(sel.value)]);
            k.pairs.sort((a, b) => a[0] - b[0]);
            markDirty();
          });
          const del = h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${L}번 ${name === 'left' ? '왼쪽' : '오른쪽'} ${ci + 1} 지우기`, disabled: list.length <= MATCH.min, onclick: () => {
            list.splice(ci, 1);
            k.pairs = k.pairs.filter((p) => (name === 'left' ? p[0] : p[1]) !== ci)
              .map(([a, b]) => (name === 'left' ? [a > ci ? a - 1 : a, b] : [a, b > ci ? b - 1 : b]));
            markDirty(); draw();
          } }, '✕');
          return h('div', { class: 'row' }, h('span', { class: 'mark' }, marks[ci]), inp, sel, del);
        }),
        h('button', { type: 'button', class: 'btn small', disabled: list.length >= MATCH.max, onclick: () => { list.push(''); markDirty(); draw(); } }, '＋ 항목'));
      const shuffle = h('input', { type: 'checkbox', checked: q.shuffle !== false, 'aria-label': `${L}번 오른쪽 섞기` });
      shuffle.addEventListener('change', () => { q.shuffle = shuffle.checked; markDirty(); });
      box.replaceChildren(h('div', { class: 'match-cols' }, side('left', q.left, LEFT_MARKS, true), side('right', q.right, RIGHT_MARKS, false)),
        h('label', { class: 'small' }, shuffle, ' 학생마다 오른쪽 순서 섞기'),
        h('p', { class: 'muted small' }, '왼쪽마다 짝을 고르세요. 짝 없는 오른쪽 항목은 함정이 됩니다. 맞은 짝 수만큼 부분 점수를 줍니다.'));
    };
    draw();
    return box;
  }

  // ----- 정답지 파일 분석 (STAGE4.md C-4) -----
  async function keyImport() {
    const ak = await import('../../core/answerkey.js');
    const input = h('input', { type: 'file', accept: '.pdf,.hwp,.hwpx,.jpg,.jpeg,.png', 'aria-label': '정답지 파일 고르기' });
    const status = h('p', { class: 'muted', role: 'status', id: 'key-status' }, `PDF·HWP·HWPX·사진(JPG·PNG). 앞에서 ${ak.MAX_PAGES}쪽까지, 쪽마다 AI 1회를 씁니다.`);
    const tableBox = h('div', { class: 'table-scroll' });
    const okBtn = h('button', { type: 'button', class: 'btn primary', disabled: true }, '고른 것 적용');
    const noBtn = h('button', { type: 'button', class: 'btn ghost' }, '닫기');
    const rebuildBtn = h('button', { type: 'button', class: 'btn danger ghost', id: 'key-rebuild', disabled: true, title: '학습지의 문항을 모두 지우고 정답지 번호·종류대로 새로 만듭니다(저장하기 전까지는 되돌릴 수 있음)' }, '문항을 모두 지우고 정답지대로 새로 만들기');
    let readItems = [];
    const overlay = h('div', { class: 'modal-backdrop key-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '정답지로 채우기' },
      h('div', { class: 'modal card wide' }, h('h2', {}, '정답지로 채우기'),
        h('p', { class: 'muted small' }, '정답지를 AI가 읽어 문항 번호별 정답을 채웁니다. 잘못 읽을 수 있으니 적용 전에 확인하세요. 이미 정답이 있는 문항은 기본으로 체크되지 않습니다. 적용 후 "저장"을 눌러야 저장됩니다.'),
        input, status, tableBox, h('div', { class: 'row wrap' }, okBtn, rebuildBtn, noBtn)));
    document.body.append(overlay);
    let stopped = false;
    let rows = [];
    noBtn.onclick = () => { stopped = true; overlay.remove(); };
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      if (!ak.keyFileKind(file.name)) { status.textContent = 'PDF·HWP·HWPX·JPG·PNG만 읽을 수 있습니다.'; return; }
      input.disabled = true;
      try {
        status.textContent = '쪽 그림으로 바꾸는 중…';
        const { pages, total } = await ak.filePages(file, (i, n) => { status.textContent = `쪽 그림으로 바꾸는 중… ${i}/${n}`; });
        const { questions } = cleaned().ws;
        const { items } = await ak.readKey(ctx, pages, questions, { stop: () => stopped, onPage: (i, n, from) => { status.textContent = `AI가 읽는 중… ${i}/${n}쪽${from ? ` (${from}번부터 이어 읽기)` : ''}`; } });
        if (stopped) return;
        readItems = items;
        rows = ak.planApply(items, draft.questions, dkey);
        status.textContent = `${pages.length}쪽에서 ${items.length}개 문항을 읽었습니다.${total > pages.length ? ` (${total}쪽 중 앞 ${pages.length}쪽만)` : ''}`;
        tableBox.replaceChildren(h('table', { class: 'roster key-plan' },
          h('thead', {}, h('tr', {}, h('th', {}, '적용'), h('th', {}, '번호'), h('th', {}, '종류'), h('th', {}, '지금'), h('th', {}, '읽은 것'))),
          h('tbody', {}, rows.map((r, i) => h('tr', { 'data-no': r.no },
            h('td', {}, r.skip ? '—' : h('input', { type: 'checkbox', checked: r.checked, 'aria-label': `${r.no}번 적용`, onchange: (e) => { rows[i].checked = e.target.checked; } })),
            h('td', {}, `${r.no}번`), h('td', {}, TYPES[r.type] || r.type), h('td', { class: 'small' }, r.before || '(비어 있음)'), h('td', { class: 'small' }, r.after))))));
        if (!rows.length) tableBox.replaceChildren(h('p', { class: 'muted' }, '정답을 찾지 못했습니다. 정답이 표시된 쪽인지 확인하세요.'));
        okBtn.disabled = !rows.some((r) => !r.skip);
        rebuildBtn.disabled = !readItems.length;
        const odd = rows.filter((r) => r.retype).length;
        if (odd >= 2) tableBox.prepend(h('p', { class: 'warn-text small' }, `종류가 다른 번호가 ${odd}개입니다. 학습지 문항 번호가 정답지와 어긋난 것일 수 있습니다. 어긋났다면 아래 '문항을 모두 지우고 정답지대로 새로 만들기'가 더 빠릅니다.`));
        track(`정답지 분석 ${pages.length}쪽`);
      } catch (e) {
        status.textContent = e.message;
        status.className = 'warn-text';
        if (!String(e.code).startsWith('ai/') && !String(e.code).startsWith('hwp/') && e.code !== 'key/kind') ctx.reportError(e, '정답지 분석');
      } finally { input.disabled = false; }
    });
    rebuildBtn.onclick = async () => {
      if (!(await ask('학습지의 문항과 정답을 모두 지우고 정답지에서 읽은 번호·종류대로 새로 만듭니다. (저장하기 전에는 새로고침하면 되돌아옵니다) 계속할까요?'))) return;
      const built = ak.planApply(readItems, [], {}).filter((r) => r.make);
      draft.questions.length = 0;
      for (const k of Object.keys(dkey)) delete dkey[k];
      for (const r of built.slice(0, LIMITS.questions)) { draft.questions.push(r.make.q); dkey[r.make.q.id] = r.make.key; }
      overlay.remove();
      markDirty(); drawQuestions();
      ctx.toast(`${draft.questions.length}개 문항을 새로 만들었습니다. 확인하고 저장하세요.`);
    };
    okBtn.onclick = () => {
      let n = 0;
      for (const r of rows) {
        if (r.skip || !r.checked) continue;
        if (r.convert) {
          // 한 문항 → 큰 문항 + 소문항 (같은 자리에 끼워 넣는다)
          const at = draft.questions.findIndex((x) => x.id === r.convert.qid);
          if (at < 0 || draft.questions.length - 1 + r.convert.make.length > LIMITS.questions) continue;
          draft.questions.splice(at, 1, ...r.convert.make.map((m) => m.q));
          delete dkey[r.convert.qid];
          for (const m of r.convert.make) dkey[m.q.id] = m.key;
        } else if (r.retype) {
          // 종류가 다른 문항을 정답지의 종류로 바꾼다(같은 자리, 배점은 그대로)
          const at = draft.questions.findIndex((x) => x.id === r.retype.qid);
          if (at < 0) continue;
          draft.questions.splice(at, 1, r.retype.make.q);
          delete dkey[r.retype.qid];
          dkey[r.retype.make.q.id] = r.retype.make.key;
        } else if (r.make) {
          if (draft.questions.length >= LIMITS.questions) break;
          // 자리: 앞 소문항 뒤(afterId) → 번호가 더 큰 문항 앞(beforeId) → 맨 끝
          const qs = draft.questions;
          const after = r.afterId ? qs.findIndex((x) => x.id === r.afterId) : -1;
          const before = r.beforeId ? qs.findIndex((x) => x.id === r.beforeId) : -1;
          if (after >= 0) qs.splice(after + 1, 0, r.make.q);
          else if (before >= 0) qs.splice(before, 0, r.make.q);
          else qs.push(r.make.q);
          dkey[r.make.q.id] = r.make.key;
        } else {
          dkey[r.qid] = { ...(dkey[r.qid] || {}), ...r.key };
          // 객관식 보기가 정답 번호보다 적으면(예: 보기 없이 만들어진 문항) 글 없는 보기를 채워 넣는다
          const q = draft.questions.find((x) => x.id === r.qid);
          if (q?.type === 'choice') {
            const need = Math.min(Math.max(LIMITS.choicesDefault, ...(r.key.answer || []).map((x) => x + 1)), LIMITS.choicesMax);
            while ((q.choices ||= []).length < need) q.choices.push('');
          }
        }
        n += 1;
      }
      overlay.remove();
      if (n) { markDirty(); drawQuestions(); }
      ctx.toast(n ? `${n}개 문항에 적용했습니다. 확인하고 저장하세요.` : '적용한 것이 없습니다.');
    };
  }

  function drawTotal() {
    const t = el.querySelector('#ws-total');
    if (t) t.textContent = `${draft.questions.filter(scored).length}문항 · 총 ${maxScore(draft)}점`;
  }
  // 문항이 4개 이상이면 문항 카드를 접어 두고 방금 넣은·복제한 것만 연다. 열림은 이 화면에서만 기억한다
  const openQs = new Set();
  function foldQ(card, q, label) {
    const prompt = String(q.prompt || '').replace(/\s+/g, ' ').trim();
    const d = fold(`${label}번 · ${TYPES[q.type]}${prompt ? ` · ${prompt.slice(0, 24)}${prompt.length > 24 ? '…' : ''}` : ''}`, [...card.childNodes],
      { open: draft.questions.length <= 3 || openQs.has(q.id), card: false, cls: card.className, meta: q.type === 'group' ? '' : `${q.points ?? 0}점` });
    d.dataset.q = q.id;
    d.addEventListener('toggle', () => { if (d.open) openQs.add(q.id); else openQs.delete(q.id); });
    return d;
  }
  function drawQuestions() {
    const labels = numberLabels(draft.questions);
    qBox.replaceChildren(...(draft.questions.length > 3 ? [foldBar(qBox)] : []),
      ...draft.questions.map((q, i) => foldQ(questionEl(q, i, labels), q, labels[q.id])));
    if (!draft.questions.length) qBox.append(h('p', { class: 'muted' }, '아래 버튼으로 문항을 넣으세요.'));
    drawTotal();
  }

  // ----- 저장·공개 -----
  function cleaned() {
    const questions = [];
    const key = {};
    for (const q of draft.questions) {
      if (q.type === 'group') { const g = { id: q.id, type: 'group', prompt: q.prompt || '' }; questions.push(g); key[q.id] = {}; continue; }
      const r0 = compactChoices({ ...q, points: Number(q.points) || 0 }, dkey[q.id] || {});
      const r = compactMatch(r0.q, r0.k);
      const qq = { ...r.q };
      if (qq.type !== 'match') { delete qq.left; delete qq.right; }
      if (qq.type !== 'choice') { delete qq.choices; delete qq.multi; }
      if (qq.type !== 'choice' && qq.type !== 'match') delete qq.shuffle;
      if (qq.type !== 'essay') delete qq.maxLength;
      if (!qq.cid) delete qq.cid;
      if (qq.type !== 'short' && qq.type !== 'essay') delete qq.pen;
      questions.push(qq);
      key[q.id] = r.k;
    }
    return { ws: { ...draft, title: draft.title.trim(), questions }, key };
  }

  async function persist({ quiet = false } = {}) {
    const { ws: w, key: k } = cleaned();
    const errs = validate(w, k, { forPublish: ws.published });
    if (errs.length) { if (!quiet) showErrors(errs); throw Object.assign(new Error(errs[0]), { code: 'ws/invalid', quiet: true }); }
    await saveWorksheet(ctx, id, w, k);
    Object.assign(ws, { title: w.title, intro: w.intro, dueAt: w.dueAt ? { toDate: () => w.dueAt } : null, files: w.files, questions: w.questions });
    dirty = false;
    saveState.textContent = '저장됨';
    saveState.className = 'muted small';
  }

  function showErrors(errs) {
    ctx.toast(errs.slice(0, 3).join(' / ') + (errs.length > 3 ? ` 외 ${errs.length - 3}개` : ''), { type: 'warn', ms: 6000 });
  }

  async function save() {
    saveBtn.disabled = true;
    try {
      await persist();
      // 저장할 때 보기 빈칸이 정리되므로 화면도 다시 그림
      draft.questions = ws.questions.map(copyQ);
      Object.assign(dkey, cleaned().key);
      drawQuestions(); drawHead();
      ctx.toast('학습지를 저장했습니다.');
      track('학습지 저장');
    } catch (e) { if (!e.quiet) ctx.reportError(e, '학습지 저장'); } finally { saveBtn.disabled = false; }
  }

  async function togglePublish() {
    const next = !ws.published;
    if (next) {
      const { ws: w, key: k } = cleaned();
      const errs = validate(w, k, { forPublish: true });
      publishErrs = errs;
      if (errs.length) { showErrors(errs); return drawHead(); }
      if (!(await ask('학생에게 공개합니다. 공개 후 문항을 고치면 이미 쓴 답과 어긋날 수 있습니다.', { ok: '공개' }))) return;
    }
    try {
      if (dirty || next) await persist();
      await patchWorksheet(ctx, id, { published: next });
      ws.published = next;
      track(`학습지 공개 ${next ? '켬' : '끔'}`);
      ctx.toast(next ? '학생에게 공개했습니다.' : '공개를 껐습니다.');
      drawHead();
    } catch (e) { if (!e.quiet) ctx.reportError(e, '학습지 공개'); }
  }

  async function toggleClosed() {
    try {
      await patchWorksheet(ctx, id, { closed: !ws.closed });
      ws.closed = !ws.closed;
      ctx.toast(ws.closed ? '마감했습니다. 학생은 더 이상 답을 고칠 수 없습니다.' : '마감을 풀었습니다.');
      drawHead();
    } catch (e) { ctx.reportError(e, '마감'); }
  }

  async function remove() {
    if (!(await ask(`'${ws.title}' 학습지와 학생 답안·채점 결과를 모두 지웁니다. 되돌릴 수 없습니다.`, { ok: '지우기', danger: true }))) return;
    try {
      await deleteWorksheet(ctx, id, (ws.questions || []).filter((q) => q.type === 'essay').map((q) => q.id));
      // Drive 파일은 휴지통으로 (권한 창이 필요하면 건너뜀)
      if (ws.files?.length && driveReady(ctx)) for (const f of ws.files) trash(ctx, f.driveId).catch(() => {});
      ctx.toast('학습지를 지웠습니다.');
      go('#/ws');
    } catch (e) { ctx.reportError(e, '학습지 삭제'); }
  }

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);

  drawHead();
  drawFiles();
  drawQuestions();
  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    if (dirty) persist({ quiet: true }).catch(() => ctx.toast('저장하지 않은 변경이 있었습니다. 다시 열어 확인하세요.', { type: 'warn', ms: 6000 }));
  };
}

/** HWP·HWPX를 PDF로 바꾸고 미리보기를 보여 준다. "이대로 올리기" → PDF Blob, 취소 → null */
export async function convertWithPreview(ctx, file) {
  const { convert } = await import('../../core/hwp2pdf.js');
  const status = h('p', { class: 'muted', role: 'status' }, '변환 프로그램을 준비하는 중… (처음 한 번은 수십 초 걸립니다)');
  const grid = h('div', { class: 'conv-pages' });
  const okBtn = h('button', { type: 'button', class: 'btn primary', disabled: true }, '이대로 올리기');
  const noBtn = h('button', { type: 'button', class: 'btn ghost' }, '취소');
  const overlay = h('div', { class: 'modal-backdrop conv-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'PDF 변환 미리보기' },
    h('div', { class: 'modal card wide' },
      h('h2', {}, `PDF로 바꾸기: ${file.name}`), status, h('div', { class: 'conv-scroll' }, grid),
      h('p', { class: 'muted small' }, '한글 프로그램과 줄바꿈·글꼴이 조금 다를 수 있습니다. 어긋나면 취소하고 한글에서 "PDF로 저장"한 파일을 올려 주세요.'),
      h('div', { class: 'row' }, okBtn, noBtn)));
  document.body.append(overlay);
  let cancelled = false;
  const answer = new Promise((ok) => {
    noBtn.onclick = () => { cancelled = true; ok(null); };
    okBtn.onclick = () => ok('ok');
  });
  let out = null;
  try {
    out = await convert(file, { onProgress: (i, n) => { status.textContent = `${i} / ${n}쪽 바꾸는 중…`; } });
    if (!cancelled) {
      status.textContent = `${out.pageCount}쪽, ${(out.blob.size / 1024 / 1024).toFixed(1)}MB. 확인하고 올려 주세요.`;
      grid.replaceChildren(...out.pages.map((src, i) => h('figure', {}, h('img', { src, alt: `${i + 1}쪽` }), h('figcaption', {}, `${i + 1}쪽`))));
      okBtn.disabled = false;
    }
  } catch (e) {
    status.textContent = e.message;
    status.className = 'warn-text';
    if (!['hwp/parse', 'hwp/too-many', 'hwp/empty'].includes(e.code)) ctx.reportError(e, 'HWP 변환');
  }
  const r = await answer;
  overlay.remove();
  return r === 'ok' && out ? out.blob : null;
}
