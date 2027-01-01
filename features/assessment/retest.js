// 재시험 요청문: 시험의 범위·문항 수·난이도·인지 수준을 그대로 두고, 이전 문제를 빼고 새 문항을 만들게 하는 글을 만든다.
// 계산·문구는 model.js(retestRequest·nextRoundTitle·distOf). 결과 파일은 새 시험의 "문항 파일 가져오기"로 넣는다. 설계: STAGE18.md "문항 수정·재시험".
import { h } from '../../core/ui.js';
import { listExamsTeacher } from './data.js';
import { requestBox } from './reqbox.js';
import { retestRequest, nextRoundTitle, roundOf, scopeGuide, DIFF } from './model.js';

/**
 * ctx, { getExam(): { id, title, limitMin }, getItems(): 이 시험 문항(정답 정보 포함), getScope(): 저장된 출제 범위|null, getMis(): 오개념 사전 }
 * 반환: 접힌 칸(details). 열 때 같은 이름의 다른 회차 시험을 읽어 이전 문제를 모은다.
 */
export function retestPanel(ctx, { getExam, getItems, getScope, getMis }) {
  let pdf = true, loaded = null;
  const focus = new Set();
  const body = h('div', { id: 'rt-body' }, h('p', { class: 'muted small' }, '불러오는 중…'));
  const box = h('details', { class: 'scope-wrap', id: 'rt-form' }, h('summary', {}, h('strong', {}, '재시험 요청문')), body);

  async function load() {
    const ex = getExam(), items = getItems();
    const all = await listExamsTeacher(ctx);
    const { base } = roundOf(ex.title);
    const same = all.filter((e) => e.id !== ex.id && roundOf(e.title).base === base);   // 이전·다른 회차(이전 문제 모으기)
    const extra = same.flatMap((e) => (e.items || []).map((x) => x.prompt)).filter(Boolean);
    const titles = [ex.title, ...same.map((e) => e.title)];
    const mis = await getMis();
    const usedMid = new Set(items.flatMap((it) => (it.choices || []).filter((c) => c.verdict === 'mis' && c.mid).map((c) => c.mid)));
    loaded = { ex, items, extra, title: nextRoundTitle(ex.title, titles), mis: mis.filter((m) => usedMid.has(m.id)), same: same.length };
  }
  const build = () => {
    if (!loaded?.items.length) { ctx.toast('문항이 있는 시험에서 만드세요.', { type: 'warn' }); return null; }
    const sc = getScope(), it0 = loaded.items[0];
    const guide = sc?.units?.length ? scopeGuide({ subject: sc.subject || it0.subject, grade: sc.grade ?? it0.grade, semester: sc.semester ?? it0.semester ?? null, publisher: sc.publisher || '', book: sc.book || '' }, { pages: sc.pages || '', units: sc.units }) : null;
    return retestRequest({ title: loaded.ex.title, exam: loaded.title, items: loaded.items, guide, minutes: loaded.ex.limitMin || 30, pdf, extra: loaded.extra, focus: loaded.mis.filter((m) => focus.has(m.id)).map((m) => ({ code: m.code, name: m.name })) });
  };
  function draw() {
    const { items, mis, title, same } = loaded;
    body.replaceChildren(
      h('p', { class: 'muted small' }, `이 시험(${items.length}문항)과 같은 범위·문항 수·난이도·인지 수준으로 새 문항을 만들게 합니다. 이 시험${same ? `과 다른 회차 ${same}개` : ''}의 문제는 usedPrompts로 보내 같거나 비슷한 문제를 막습니다. 새 시험 제목은 "${title}"입니다.`),
      h('p', { class: 'small' }, `난이도: ${Object.entries(DIFF).map(([k, t]) => `${t} ${items.filter((x) => (x.diff || 'mid') === k).length}`).join(' · ')}`),
      loaded.ex && !getScope() ? h('p', { class: 'muted small' }, '저장된 출제 범위가 없어 범위는 문항의 차시·쪽수로 정합니다. 위 "출제 범위"를 고르면 더 정확합니다.') : null,
      mis.length ? h('div', { class: 'small' }, h('p', {}, '강화할 오개념(선택): 고르면 그 오개념을 오답으로 쓰는 문항을 늘립니다.'),
        mis.map((m) => h('label', { class: 'block' }, h('input', { type: 'checkbox', 'data-mid': m.id, onchange: (e) => { if (e.currentTarget.checked) focus.add(m.id); else focus.delete(m.id); } }), ` ${m.code} ${m.name}`))) : h('p', { class: 'muted small' }, '이 시험 문항에 연결된 오개념이 없습니다.'),
      h('label', { class: 'block small' }, '결과 파일 ', h('select', { id: 'rt-pdf', 'aria-label': '결과 파일', onchange: (e) => { pdf = e.currentTarget.value === '1'; } }, h('option', { value: '1' }, 'JSON과 PDF 3개'), h('option', { value: '0' }, 'JSON만'))),
      requestBox(ctx, { id: 'rt', build, fileName: 'item-retest-request.txt', copied: `재시험 요청문을 복사했습니다. Claude 문항 만들기 스킬에 붙여넣고, 결과는 "${title}" 시험을 새로 만들어 가져오세요.` }).el);
  }
  box.addEventListener('toggle', async () => {
    if (!box.open) return;
    try { await load(); draw(); } catch (e) { body.replaceChildren(h('p', { class: 'muted small' }, '불러오지 못했습니다.')); ctx.reportError(e, '재시험 요청문 준비'); }
  });
  return box;
}
