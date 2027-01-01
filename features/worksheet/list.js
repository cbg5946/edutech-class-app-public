// 학습지 목록 #/ws — 교사: 전체(상태·제출 수, 새 학습지) / 학생: 공개된 것(내 상태)
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { createPicker } from '../../core/picklist.js';
import { createPager } from '../../core/loadmore.js';
import { trash, driveReady } from '../../core/drive.js';
import { listForTeacher, deleteWorksheet, listForStudent, submittedCount, createWorksheet } from './data.js';
import { wsState, studentState, dueLabel, LIMITS } from './model.js';

export async function worksheetListPage(el, _p, ctx) {
  setTitle('학습지');
  const box = h('div', { class: 'ws-list', id: 'ws-list' });
  el.append(h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, '학습지')),
    ctx.role === 'teacher' ? [newForm(ctx), h('p', { class: 'muted small', id: 'ws-need-file' }, '학습지는 문제가 담긴 자료 파일(PDF·HWP·HWPX)을 올리고, 학생이 그 자료를 보면서 답을 적는 방식입니다. 만들기 전에 자료 파일을 준비해 주세요.')] : null, box));
  try {
    if (ctx.role === 'teacher') await teacherList(ctx, box);
    else await studentList(ctx, box);
  } catch (e) { ctx.reportError(e, '학습지 목록'); }
}

function newForm(ctx) {
  const input = h('input', { type: 'text', maxlength: String(LIMITS.title), placeholder: '예: 6-2 국어 1단원 1회', 'aria-label': '새 학습지 제목' });
  const btn = h('button', { type: 'submit', class: 'btn primary' }, '＋ 새 학습지');
  return h('form', { class: 'row new-ws', onsubmit: async (e) => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return ctx.toast('제목을 적어 주세요.', { type: 'warn' });
    btn.disabled = true;
    try {
      const id = await createWorksheet(ctx, title.slice(0, LIMITS.title));
      track('학습지 만들기');
      go(`#/ws/${id}/edit`);
    } catch (err) { ctx.reportError(err, '학습지 만들기'); } finally { btn.disabled = false; }
  } }, input, btn);
}

async function teacherList(ctx, box, pg = createPager(15)) {
  const list = await listForTeacher(ctx);
  if (!list.length) return box.replaceChildren(h('p', { class: 'muted' }, '아직 학습지가 없습니다. 위에서 제목을 적고 만들어 보세요.'));
  const pk = createPicker({
    ctx, noun: '학습지', ids: () => pg.visible(list).map((x) => x.id), total: () => list.length,
    message: (ids) => `학습지 ${ids.length}개와 학생 답안·채점 결과를 모두 지웁니다. 되돌릴 수 없습니다.`,
    again: (ids) => `정말 학습지 ${ids.length}개를 지울까요? 학생 답안과 채점 결과가 모두 사라집니다.`,
    remove: async (ids) => {
      for (const id of ids) {
        const ws = list.find((x) => x.id === id);
        await deleteWorksheet(ctx, id, (ws.questions || []).filter((q) => q.type === 'essay').map((q) => q.id));
        if (ws.files?.length && driveReady(ctx)) for (const f of ws.files) trash(ctx, f.driveId).catch(() => {});
      }
    },
    reload: () => teacherList(ctx, box, pg),
  });
  let active = 0;
  try { active = (await ctx.roster()).filter((s) => s.active).length; } catch { /* 명단 없이 표시 */ }
  function draw() {
    pk.resetBoxes();
    const rows = pg.visible(list).map((ws) => {
      const count = h('span', { class: 'muted small' }, '');
      const state = wsState(ws);
      if (ws.published) {
        submittedCount(ctx, ws.id).then((n) => { count.textContent = `제출 ${n}/${active || '?'}`; })
          .catch((e) => ctx.reportError(e, '제출 수'));
      }
      return h('div', { class: 'ws-row', 'data-ws': ws.id },
        pk.box(ws.id, ws.title),
        h('a', { class: 'ws-title', href: `#/ws/${ws.id}/edit` }, ws.title),
        h('span', { class: `badge st-${state}` }, state),
        ws.dueAt ? h('span', { class: 'muted small' }, dueLabel(ws.dueAt)) : null,
        count,
        h('span', { class: 'row' },
          h('a', { class: 'btn small', href: `#/ws/${ws.id}/edit` }, '편집'),
          ws.published ? h('a', { class: 'btn small', href: `#/ws/${ws.id}/results` }, '제출·채점') : null));
    });
    box.replaceChildren(pk.bar, ...rows, ...kids(pg.row(list.length, (btn) => keepView(draw, btn))));   // 다 읽은 뒤에 한 번에 바꿔 깜박이지 않게
    pk.sync();
  }
  draw();
}

async function studentList(ctx, box) {
  const list = await listForStudent(ctx);
  if (!list.length) return box.append(h('p', { class: 'muted' }, '선생님이 아직 보여 준 학습지가 없습니다.'));
  for (const ws of list) {
    const st = studentState(ws, ws.sub, ws.result);
    box.append(h('a', { class: 'ws-row link', href: `#/ws/${ws.id}`, 'data-ws': ws.id },
      h('span', { class: 'ws-title' }, ws.title),
      h('span', { class: `badge st-${st}` }, st),
      ws.result?.released ? h('span', { class: 'small' }, `${ws.result.score} / ${ws.result.max}점`) : null,
      ws.dueAt && st !== '돌려받음' ? h('span', { class: 'muted small' }, dueLabel(ws.dueAt)) : null));
  }
}

/** 학생 내 화면용: 해야 할 학습지 수와 목록 상위 몇 개 */
export async function studentSummary(ctx) {
  const list = await listForStudent(ctx);
  return list.map((ws) => ({ ws, state: studentState(ws, ws.sub, ws.result) }));
}
