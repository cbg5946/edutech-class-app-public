// 휴대폰 빠른 입력 #/notes/q (교사): 큰 번호 버튼 → 영역 + 한 줄 → 저장 → 다시 격자. 기록 쓰기 전용. STAGE14.md 4절.
import { h, setTitle } from '../../core/ui.js';
import { getSettings } from './data.js';
import { noteForm } from './mini.js';

export async function notesPhonePage(el, _p, ctx) {
  setTitle('누가기록 빠른 입력');
  const box = h('div', { id: 'notes-phone', class: 'notes-phone' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(box);
  let settings, roster;
  try { [settings, roster] = await Promise.all([getSettings(ctx), ctx.roster()]); } catch (e) { return ctx.reportError(e, '누가기록 불러오기'); }
  const students = roster.filter((s) => s.active !== false);
  let doneSids = new Set();

  function grid() {
    box.replaceChildren(
      h('div', { class: 'section-head' }, h('h2', {}, '누가기록'), h('a', { class: 'btn small ghost', href: '#/notes' }, '전체 화면')),
      h('p', { class: 'muted small' }, doneSids.size ? `번호 앞에 ●가 붙은 학생은 방금 기록했습니다(${doneSids.size}명). 화면을 나가면 표시만 사라지고 기록은 남습니다.` : '학생 번호를 누른 뒤 키워드를 누르거나 한 줄만 적으세요.'),
      h('div', { class: 'chips phone-grid', id: 'phone-grid' }, ...students.map((s) =>
        h('button', { type: 'button', class: `chip phone-stu${doneSids.has(s.sid) ? ' picked' : ''}`, dataset: { sid: s.sid }, onclick: () => one(s) }, `${doneSids.has(s.sid) ? '● ' : ''}${s.number}`))));
  }
  function one(s) {
    // 글 칸에 초점을 두지 않는다: 휴대폰 자판이 올라오면 키워드가 가려진다
    const form = noteForm(ctx, { settings, getSids: () => [s.sid], compact: true, onSaved: () => { doneSids.add(s.sid); grid(); } });
    box.replaceChildren(h('div', { class: 'section-head' }, h('h2', {}, `${s.number}번`), h('button', { type: 'button', class: 'btn small ghost', id: 'phone-back', onclick: grid }, '← 번호 목록')), form.el);
  }
  grid();
}
