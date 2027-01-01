// 목록에서 여러 개를 골라 한 번에 지우는 공통 부품(성취기준 탭과 같은 모양: 체크 → 위쪽 줄에 "n개 고름 · 삭제").
// 쓰는 법: const pk = createPicker({ noun, message, remove, reload });
//   행마다 pk.box(id, 이름) 체크칸을 넣고, 목록 위에 pk.bar() 줄을 넣는다. 삭제는 묻는 창을 거친다.
import { h } from './ui.js';
import { ask } from './ask.js';

/** 체크 집합에 ids를 넣거나(on) 뺀다. 테스트용 순수 함수 */
export function setPicks(set, ids, on) {
  for (const id of ids) { if (on) set.add(id); else set.delete(id); }
  return set;
}

/**
 * noun: "시험"처럼 세는 말 / message(ids): 묻는 창 글 / remove(ids): 실제 삭제(실패하면 throw)
 * again(ids): 있으면 한 번 더 묻는 글(중요한 목록용)
 * reload(): 지운 뒤 목록을 다시 그리기 / ctx: toast·reportError / ids: 지금 화면에 **보이는** id를 돌려주는 함수("더 보기"로 숨은 것은 빼야 "모두 고르기"가 숨은 항목을 모르게 고르지 않는다)
 * total(): 숨은 것까지 모두 몇 개인지(있으면 숨은 항목이 있을 때 "보이는 n개 모두 고르기"로 알려 줌)
 */
export function createPicker({ ctx, noun, message, remove, reload, ids, again, total }) {
  const picked = new Set();
  const boxes = new Map();   // id → 체크칸
  const bar = h('div', { class: 'row bank-bulk pick-bar', 'data-pickbar': noun });
  const all = h('input', { type: 'checkbox', 'aria-label': `${noun} 모두 고르기`,
    onchange: (e) => { const on = e.currentTarget.checked; setPicks(picked, ids(), on); sync(); } });
  const count = h('span', { class: 'small', 'data-pick-count': '' });
  const del = h('button', { type: 'button', class: 'btn small ghost danger', 'data-pick-delete': '', onclick: (e) => doDelete(e.currentTarget) }, '삭제');
  const cancel = h('button', { type: 'button', class: 'btn small ghost', onclick: () => { picked.clear(); sync(); } }, '고르기 취소');
  const allText = h('span', {}, ' 모두 고르기');
  bar.append(h('label', { class: 'small' }, all, allText), count, del, cancel);

  function sync() {
    const have = ids();
    for (const id of [...picked]) if (!have.includes(id)) picked.delete(id);
    for (const [id, input] of boxes) input.checked = picked.has(id);
    all.checked = have.length > 0 && have.every((id) => picked.has(id));
    all.disabled = !have.length;
    count.textContent = picked.size ? `${picked.size}개 고름` : '';
    del.hidden = cancel.hidden = !picked.size;
    bar.hidden = !have.length;
    const hidden = total ? total() - have.length : 0;
    allText.textContent = hidden > 0 ? ` 보이는 ${have.length}개 모두 고르기` : ' 모두 고르기';
    all.setAttribute('aria-label', hidden > 0 ? `보이는 ${noun} ${have.length}개 모두 고르기` : `${noun} 모두 고르기`);
  }

  async function doDelete(btn) {
    const list = [...picked];
    if (!list.length) return;
    if (!(await ask(message(list), { ok: '지우기', danger: true }))) return;
    // 중요한 목록(again 글이 있는 것)은 한 번 더 묻는다
    if (again && !(await ask(again(list), { ok: '정말 지우기', danger: true }))) return;
    btn.disabled = true;
    try {
      await remove(list);
      ctx.toast(`${noun} ${list.length}개를 지웠습니다.`, { ms: 4000 });
      picked.clear();
      await reload();
    } catch (e) { ctx.reportError(e, `${noun} 지우기`); }
    btn.disabled = false;
    sync();
  }

  sync();

  return {
    picked,
    bar,
    sync,
    /** 행에 넣는 체크칸. 목록을 다시 그릴 때마다 새로 만들면 된다 */
    box(id, name) {
      const input = h('input', { type: 'checkbox', class: 'pick', 'data-pick': id, checked: picked.has(id), 'aria-label': `고르기: ${name}`,
        onchange: (e) => { setPicks(picked, [id], e.currentTarget.checked); sync(); } });
      boxes.set(id, input);
      return h('label', { class: 'pick-box' }, input);
    },
    /** 목록을 다시 그리기 직전에 부른다(낡은 체크칸 비우기) */
    resetBoxes() { boxes.clear(); },
  };
}
