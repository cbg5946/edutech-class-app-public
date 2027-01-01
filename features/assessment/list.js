// 단원평가 첫 화면 #/exam — 교사: 시험 목록·새 시험, 문항 은행·오개념 사전·성취기준으로 가는 길 / 학생: 공개된 시험(내 상태)
import { h, setTitle } from '../../core/ui.js';
import { fold } from '../../core/fold.js';
import { createPicker } from '../../core/picklist.js';
import { listExamsTeacher, listExamsStudent, countExam, deleteExam } from './data.js';
import { examState, EXAM_STATE, examAction, audStudents } from './model.js';

/** 교사 단원평가 화면 위쪽 메뉴 */
export function subnav(active) {
  const a = (href, label, key) => h('a', { class: `btn small${active === key ? ' primary' : ''}`, href, 'aria-current': active === key ? 'page' : null }, label);
  return h('nav', { class: 'row ex-nav', 'aria-label': '단원평가 메뉴' },
    a('#/exam', '시험', 'exam'), a('#/exam/bank', '문항 은행', 'bank'),
    a('#/exam/mis', '오개념 사전', 'mis'));
}

const when = (t) => {
  if (!t) return '';
  const d = t.toDate ? t.toDate() : new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const periodLabel = (ex) => (ex.startAt || ex.endAt ? `${ex.startAt ? when(ex.startAt) : '지금'} ~ ${ex.endAt ? when(ex.endAt) : '마감 버튼'}` : '');

export async function examListPage(el, _p, ctx) {
  setTitle('단원평가');
  const box = h('div', { class: 'ws-list', id: 'ex-list' }, h('p', { class: 'muted' }, '불러오는 중…'));
  if (ctx.role === 'teacher') {
    el.append(subnav('exam'), h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, '단원평가')),
      h('p', { class: 'muted small' }, '새 시험 안에서 제목을 적고, 문항 파일을 가져오거나 문항 은행에서 골라 넣습니다. 마감하면 채점까지 되고, 결과는 확인한 뒤 공개해야 학생에게 보입니다.'),
      h('div', { class: 'row' }, h('a', { class: 'btn primary', id: 'ex-new', href: '#/exam/new/edit' }, '＋ 새 시험')), box));
  } else {
    el.append(h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, '단원평가')), box));
  }
  try {
    if (ctx.role === 'teacher') await teacherList(ctx, box); else await studentList(ctx, box);
  } catch (e) { ctx.reportError(e, '단원평가 목록'); }
}

async function teacherList(ctx, box) {
  const [list, roster] = await Promise.all([listExamsTeacher(ctx), ctx.roster()]);
  if (!list.length) return box.replaceChildren(h('p', { class: 'muted' }, '아직 시험이 없습니다. "＋ 새 시험"을 눌러 만들어 보세요.'));
  // 응시 중이거나 마감한 시험만 제출 수를 센다. 못 세어도 목록은 보여 준다
  const counts = Object.fromEntries(await Promise.all(list.filter((ex) => ['open', 'closed'].includes(examState(ex)))
    .map(async (ex) => [ex.id, await countExam(ctx, ex.id).catch(() => null)])));
  const pk = createPicker({
    ctx, noun: '시험', ids: () => list.map((x) => x.id),
    message: (ids) => `시험 ${ids.length}개와 응시 기록·결과를 모두 지울까요? 되돌릴 수 없습니다. 문항 은행 문항은 남습니다.`,
    again: (ids) => `정말 시험 ${ids.length}개를 지울까요? 응시 기록과 결과가 모두 사라집니다.`,
    remove: async (ids) => { for (const id of ids) await deleteExam(ctx, id); },
    reload: () => teacherList(ctx, box),
  });
  const row = (ex) => {
    const st = examState(ex);
    const n = counts[ex.id];
    const act = examAction(st, n?.graded > 0);
    const href = `#/exam/${ex.id}/${act.to}`;
    return h('div', { class: 'ws-row', 'data-exam': ex.id },
      pk.box(ex.id, ex.title),
      h('a', { class: 'ws-title', href }, ex.title),
      h('span', { class: `badge ex-${st}` }, EXAM_STATE[st]),
      n ? h('b', { class: 'small ex-sent' }, `제출 ${n.sent}/${audStudents(ex, roster).length}`) : null,
      h('span', { class: 'muted small' }, [`${(ex.items || []).length}문항`, !ex.aud || ex.aud.includes('all') ? '' : `대상 ${ex.aud.length}명`, st === 'wait' || st === 'open' ? periodLabel(ex) : ''].filter(Boolean).join(' · ')),
      h('a', { class: `btn small${st === 'closed' ? ' primary' : ''}`, href, 'aria-label': `${ex.title} ${act.label}` }, act.label));
  };
  const past = list.filter((ex) => examState(ex) === 'released');
  const now = list.filter((ex) => !past.includes(ex));
  pk.resetBoxes();
  box.replaceChildren(pk.bar, ...(now.length ? now.map(row) : [h('p', { class: 'muted' }, '진행 중인 시험이 없습니다.')]));
  if (past.length) box.append(fold('지난 시험', [h('div', { class: 'ws-list' }, past.map(row))], { key: 'exam:past', id: 'ex-past', meta: `${past.length}개 · 학생에게 결과를 공개한 시험`, card: false, cls: 'fold-sub' }));
  pk.sync();
}

/** 학생 상태: 아직 안 함 / 푸는 중 / 제출 완료 / 결과 보기 */
export function studentExamState(ex) {
  if (ex.attempt?.redo?.status === 'open') return '다시 풀기';
  if (ex.result?.released) return '결과 보기';
  if (ex.attempt?.status === 'submitted' || ex.attempt?.status === 'locked') return '제출 완료';
  if (ex.attempt) return '푸는 중';
  return '아직 안 함';
}

async function studentList(ctx, box) {
  const list = await listExamsStudent(ctx);
  box.replaceChildren();
  if (!list.length) return box.append(h('p', { class: 'muted' }, '선생님이 아직 낸 단원평가가 없습니다.'));
  for (const ex of list) {
    const st = studentExamState(ex);
    const es = examState(ex);
    box.append(h('a', { class: 'ws-row link', href: `#/exam/${ex.id}`, 'data-exam': ex.id },
      h('span', { class: 'ws-title' }, ex.title),
      h('span', { class: 'badge' }, st),
      st === '다시 풀기' ? h('span', { class: 'muted small' }, `${ex.attempt.redo.ids?.length || 0}문제`) : st === '아직 안 함' || st === '푸는 중' ? h('span', { class: 'muted small' }, es === 'wait' ? '아직 시작 전' : es === 'closed' ? '마감' : `${(ex.items || []).length}문제 · ${ex.limitMin}분`) : null));
  }
}
