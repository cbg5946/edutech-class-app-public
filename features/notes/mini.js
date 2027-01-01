// 기록 입력 창(영역 칩 + 키워드 + 글 + 날짜 + 저장). 빠른 기록·휴대폰 화면·학습지 결과 등에서 같이 쓴다. STAGE14.md 4·8절.
import { h, keepView } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { buildNotes, charCount, dateStr, TEXT_MAX } from './model.js';
import { addDirty } from '../../core/dirty.js';
import { addNotes, getSettings } from './data.js';
import { hasSentence, toggleSentence } from './keywords.js';

/**
 * 입력 창 상자를 만든다.
 * opts: { settings, getSids: () => [sid], text?, area?, src?, onSaved?(n), compact? }
 * 돌려줌: { el, setText(t), focus() }
 */
export function noteForm(ctx, opts) {
  const { settings, getSids, src, onSaved } = opts;
  let area = opts.area && settings.areas.some((a) => a.id === opts.area) ? opts.area : settings.areas[0].id;
  const areaBox = h('div', { class: 'chips', role: 'group', 'aria-label': '영역' });
  const keyBox = h('div', { class: 'chips note-keys', role: 'group', 'aria-label': '키워드' });
  const keyHelp = h('p', { class: 'muted small' });
  const ta = h('textarea', { id: 'note-text', rows: opts.compact ? '2' : '3', maxlength: String(TEXT_MAX), placeholder: '관찰한 것을 한두 문장으로', 'aria-label': '기록 내용' });
  addDirty(() => ta.isConnected && ta.value.trim() !== '');   // 쓰던 글이 있으면 경로 표시줄로 나갈 때 묻는다
  const date = h('input', { type: 'date', id: 'note-date', value: dateStr(), 'aria-label': '관찰한 날' });
  const count = h('span', { class: 'muted small' }, '');
  const save = h('button', { type: 'button', class: 'btn primary', id: 'note-save' }, '저장');
  ta.value = opts.text || '';

  // 글이 바뀔 때마다: 글자 수, 그리고 문장이 들어 있는 키워드만 눌린 모양으로
  const upCount = () => {
    count.textContent = `${charCount(ta.value)}/${TEXT_MAX}`;
    for (const b of keyBox.children) {
      const on = hasSentence(ta.value, b.dataset.text);
      b.classList.toggle('picked', on); b.setAttribute('aria-pressed', String(on));
    }
  };
  function pressKey(k) {   // 초점을 글 칸으로 옮기지 않는다(휴대폰 자판이 올라와 키워드를 가리지 않게)
    const next = toggleSentence(ta.value, k.text, TEXT_MAX);
    if (next === null) { ctx.toast(`${TEXT_MAX}자를 넘어 넣지 못했습니다. 글을 줄이거나 저장한 뒤 새로 쓰세요.`, { type: 'warn' }); return; }
    ta.value = next; ta.scrollTop = ta.scrollHeight; upCount();
  }
  function drawChips() {
    areaBox.replaceChildren(...settings.areas.map((a) => h('button', { type: 'button', class: `chip${a.id === area ? ' picked' : ''}`, dataset: { area: a.id }, 'aria-pressed': String(a.id === area),
      onclick: (e) => keepView(() => { area = a.id; drawChips(); }, e.currentTarget) }, `${a.icon || ''} ${a.name}`.trim())));
    const keys = settings.keywords[area] || [];
    keyBox.replaceChildren(...keys.map((k) => h('button', { type: 'button', class: 'chip', dataset: { key: k.key, text: k.text }, title: k.text, onclick: () => pressKey(k) }, k.key)));
    keyHelp.textContent = keys.length ? '키워드를 누르면 아래 글에 문장이 들어가고, 다시 누르면 빠집니다. 본 그대로 고쳐 쓰세요.' : '이 영역에는 키워드가 없습니다. 설정의 누가기록에서 넣을 수 있습니다.';
    upCount();
  }
  ta.addEventListener('input', upCount);
  save.onclick = async () => {
    let docs;
    try { docs = buildNotes(getSids(), { date: date.value, area, text: ta.value, src }); } catch (e) { ctx.toast(e.message, { type: 'warn' }); return; }
    save.disabled = true;
    try {
      await addNotes(ctx, docs);
      track(`누가기록 저장 ${docs.length}명`);   // 내용·학생은 기록하지 않는다
      ta.value = ''; upCount();
      ctx.toast(`${docs.length}명에게 기록했습니다.`);
      onSaved?.(docs);
    } catch (e) { ctx.reportError(e, '누가기록 저장'); }
    save.disabled = false;
  };
  drawChips();
  const el = h('div', { class: 'note-form' }, areaBox, keyHelp, keyBox, ta, h('div', { class: 'row' }, date, count, save));
  return { el, setText: (t) => { ta.value = t; upCount(); }, focus: () => ta.focus() };
}

/** 다른 화면에서 쓰는 작은 창. 학생 한 명을 정해 열고, 닫으면 사라진다. opts: { sid, label, text, area, src } */
export async function openNoteDialog(ctx, opts) {
  let settings;
  try { settings = await getSettings(ctx); } catch (e) { ctx.reportError(e, '누가기록 설정 읽기'); return; }
  const close = () => back.remove();
  const form = noteForm(ctx, { settings, getSids: () => [opts.sid], text: opts.text, area: opts.area, src: opts.src, onSaved: close });
  const back = h('div', { class: 'modal-backdrop', id: 'note-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': '관찰 기록 남기기' },
    h('div', { class: 'modal card' }, h('h2', {}, `${opts.label || '관찰 기록'}`), form.el,
      h('button', { type: 'button', class: 'btn ghost', id: 'note-cancel', onclick: close }, '닫기')));
  document.body.append(back);
  form.focus();
}
