// 설정 화면 "진도표 나눠 주기"(운영자용): 다른 교사가 진도표를 받을 때 넣는 교사용 코드를 만들고 지운다. STAGE31.md
// 코드는 pacingCodes/main.codes(교사만 읽기·쓰기)에 두고, 서버 함수 /api/pacing이 받을 때 확인한다. 고치면 바로 적용된다(다시 배포 불필요).
import { h } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { makePacingCode } from './model.js';

export function pacingShareCard(ctx) {
  const { F, db } = ctx;
  const ref = () => F.doc(db, 'pacingCodes', 'main');
  let codes = [];
  const list = h('div', { id: 'pacing-codes' }, h('p', { class: 'muted small' }, '불러오는 중…'));
  const state = h('p', { class: 'muted small', role: 'status', id: 'pacing-share-state' });
  const save = async (next) => { await F.setDoc(ref(), { codes: next, updatedAt: F.serverTimestamp() }); codes = next; draw(); };
  function draw() {
    list.replaceChildren(...(codes.length ? codes.map((c) => h('div', { class: 'row', 'data-code': c },
      h('code', { class: 'pacing-code' }, c),
      h('button', { type: 'button', class: 'btn', 'aria-label': `코드 ${c} 복사`, onclick: async () => {
        try { await navigator.clipboard.writeText(c); state.textContent = '복사했습니다.'; } catch { state.textContent = '복사하지 못했습니다. 코드를 길게 눌러 복사하세요.'; }
      } }, '복사'),
      h('button', { type: 'button', class: 'btn danger', 'aria-label': `코드 ${c} 지우기`, onclick: async (e) => {
        const b = e.currentTarget;
        if (!(await ask('이 코드를 지울까요? 이 코드로 받던 선생님은 새 진도표를 받지 못합니다(이미 받아 둔 것은 계속 쓸 수 있습니다).', { ok: '지우기', danger: true }))) return;
        b.disabled = true;
        try { await save(codes.filter((x) => x !== c)); state.textContent = '지웠습니다.'; } catch (err) { b.disabled = false; ctx.reportError(err, '진도표 코드 지우기'); }
      } }, '지우기'))) : [h('p', { class: 'muted small' }, '만든 코드가 없습니다. 코드를 만들어 진도표를 나눠 줄 선생님께 알려 주세요.')]));
  }
  F.getDoc(ref()).then((s) => { codes = Array.isArray(s.data()?.codes) ? s.data().codes : []; draw(); }).catch((e) => { list.replaceChildren(h('p', { class: 'muted small' }, '코드를 읽지 못했습니다.')); ctx.reportError(e, '진도표 코드 읽기'); });
  return h('section', { class: 'card', id: 'pacing-share' }, h('h2', {}, '진도표 나눠 주기'),
    h('p', { class: 'muted small' }, '출판사 진도표는 공개 주소에 없고, 여기서 만든 교사용 코드를 넣은 선생님의 앱만 받아 갑니다. 내 앱에는 코드가 필요 없습니다. 코드를 지우면 그 코드는 바로 막힙니다. 코드는 믿는 선생님께만 알려 주세요.'),
    list,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'pacing-code-new', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await save([...codes, makePacingCode()]); state.textContent = '새 코드를 만들었습니다.'; } catch (err) { ctx.reportError(err, '진도표 코드 만들기'); } finally { b.disabled = false; }
    } }, '새 코드 만들기')),
    state);
}
