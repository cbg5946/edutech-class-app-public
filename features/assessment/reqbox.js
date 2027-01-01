// 요청문 확인·고치기 칸: 조건대로 요청문을 만들어 글상자에 보여 주고, 교사가 읽고 고친 글을 그대로 복사·내려받는다.
// 요청문 3종(문항 만들기·수정·재시험)이 같이 쓴다. 글 만들기는 각 화면의 build()가 맡고(안내를 띄우고 null을 돌려줄 수 있음), 여기서는 보이기·고치기·복사만 한다.
import { h } from '../../core/ui.js';
import { download } from '../../core/backup.js';

/**
 * id: 'rq' 같은 접두어(단추 id: -make -copy -dl, 글상자 id: -text), build(): 글|null, fileName: 내려받는 파일 이름, copied: 복사 뒤 안내 글
 * 반환: { el, reset() } reset은 대상(고른 문항 등)이 바뀌어 보이던 글이 낡았을 때 비운다.
 */
export function requestBox(ctx, { id, build, fileName, copied }) {
  const area = h('textarea', { id: `${id}-text`, rows: 16, spellcheck: 'false', 'aria-label': '요청문(고칠 수 있음)', style: 'width:100%;font-family:inherit', hidden: true });
  const hint = h('p', { class: 'muted small', hidden: true, id: `${id}-hint` }, '아래 글이 Claude에 붙여넣을 요청문입니다. 읽어 보고 고칠 곳은 바로 고치세요. 위 조건을 바꿨다면 "다시 만들기"를 누르세요(고친 글은 새 글로 바뀝니다).');
  const copy = h('button', { type: 'button', class: 'btn', id: `${id}-copy`, disabled: true, onclick: async () => {
    if (!area.value.trim()) return ctx.toast('요청문이 비었습니다. "요청문 만들기"를 누르세요.', { type: 'warn' });
    try { await navigator.clipboard.writeText(area.value); ctx.toast(copied, { ms: 6000 }); } catch { ctx.toast('복사하지 못했습니다. 글을 직접 선택해 복사하거나 "내려받기"를 쓰세요.', { type: 'warn' }); }
  } }, '복사');
  const dl = h('button', { type: 'button', class: 'btn ghost', id: `${id}-dl`, disabled: true, onclick: () => { if (area.value.trim()) download(fileName, area.value); } }, '내려받기');
  const make = h('button', { type: 'button', class: 'btn', id: `${id}-make`, onclick: () => {
    const t = build();
    if (!t) return;
    area.value = t; area.hidden = false; hint.hidden = false; copy.disabled = false; dl.disabled = false;
    make.textContent = '다시 만들기';
    area.scrollIntoView({ block: 'nearest' });
  } }, '요청문 만들기');
  return {
    el: h('div', { class: 'req-box' }, h('div', { class: 'row' }, make, copy, dl), hint, area),
    reset() { area.value = ''; area.hidden = true; hint.hidden = true; copy.disabled = true; dl.disabled = true; make.textContent = '요청문 만들기'; },
  };
}
