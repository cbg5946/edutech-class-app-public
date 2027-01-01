// 앱 안 확인 창·입력 창. 브라우저 기본 창(confirm·prompt) 대신 쓴다. DESIGN.md 6절.
// ask(글, { ok, danger }) → true/false,  askText(글, { value, … }) → 글 또는 null(취소).
// Esc·취소·바깥 누름은 모두 '취소'. 창을 닫으면 누르기 전 버튼으로 초점이 돌아간다(<dialog> 기본 동작).
import { h } from './ui.js';

/** 첫 문장은 제목으로, 나머지는 아래 설명으로 나눈다 */
export function splitMessage(message) {
  const t = String(message).trim();
  const m = t.match(/^([^\n]*?[.?!])(?:\s+|$)([\s\S]*)$/) || t.match(/^([^\n]+)\n([\s\S]*)$/);
  return m ? [m[1], m[2].trim()] : [t, ''];
}

function open(message, { ok = '확인', cancel = '취소', danger = false } = {}, input = null) {
  return new Promise((resolve) => {
    let result = input ? null : false;
    const [first, body] = splitMessage(message);
    const yes = h('button', { type: 'submit', class: `btn ${danger ? 'danger' : 'primary'}`, 'data-ask': 'ok' }, ok);
    const no = h('button', { type: 'button', class: 'btn', 'data-ask': 'cancel', onclick: () => dlg.close() }, cancel);
    const dlg = h('dialog', { class: 'ev-dialog ask-dialog', role: 'alertdialog', 'aria-labelledby': 'ask-title', 'aria-describedby': body ? 'ask-body' : null },
      h('form', { onsubmit: (e) => { e.preventDefault(); result = input ? input.value : true; dlg.close(); } },
        h('p', { id: 'ask-title', class: 'ask-title' }, first),
        body ? h('p', { id: 'ask-body', class: 'ask-body' }, body) : null,
        input,
        h('div', { class: 'row ask-actions' }, no, yes)));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    const leave = () => dlg.close();   // 뒤로 가기 등으로 화면이 바뀌면 취소로 본다
    window.addEventListener('hashchange', leave);
    dlg.addEventListener('close', () => { window.removeEventListener('hashchange', leave); dlg.remove(); resolve(result); }, { once: true });
    document.body.append(dlg);
    dlg.showModal();
    // 되돌릴 수 없는 일은 '취소'에 초점을 두어 Enter를 잘못 눌러도 지워지지 않게 한다
    (input || (danger ? no : yes)).focus();
    input?.select();
  });
}

export const ask = (message, opts) => open(message, opts);
export const askText = (message, { value = '', type = 'text', inputmode = null, maxlength = null, ...opts } = {}) =>
  open(message, opts, h('input', { type, value, inputmode, maxlength, class: 'ask-input', 'aria-labelledby': 'ask-title' }));
