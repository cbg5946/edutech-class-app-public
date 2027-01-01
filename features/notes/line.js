// 학생 타임라인 + 종합의견 초안 도우미 #/notes/{sid} (교사). 열 때 PIN 확인(설정), 5분 입력이 없으면 닫는다. STAGE14.md 5·6절.
import { h, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { confirmPin, pinReady } from '../../core/lock.js';
import { track } from '../../core/errors.js';
import { toCsv, csvFileName, download } from '../../core/backup.js';
import { listStudent, listAll, updateNote, deleteNote, getSettings } from './data.js';
import { addDirty } from '../../core/dirty.js';
import { filterNotes, countByArea, rangeOf, dateStr, groupByArea, gatherDraft, charCount, notesCsvRows, TEXT_MAX } from './model.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import { iconEl } from '../../core/icons.js';

const IDLE_MS = 5 * 60 * 1000;

export async function notesLinePage(el, { sid }, ctx) {
  setTitle('누가기록 타임라인');
  const box = h('div', { id: 'notes-line' });
  el.append(box);
  let settings, roster;
  try { [settings, roster] = await Promise.all([getSettings(ctx), ctx.roster()]); } catch (e) { ctx.reportError(e, '누가기록 불러오기'); return; }
  const students = roster.filter((s) => s.active !== false);
  const stu = roster.find((s) => s.sid === sid);
  if (!stu) { box.append(h('p', { class: 'muted' }, '학생을 찾을 수 없습니다.'), h('a', { class: 'btn', href: '#/notes' }, '빠른 기록으로')); return; }

  if (settings.pinGate) {
    if (!(await pinReady(ctx))) {
      box.append(h('section', { class: 'card' }, h('h2', {}, 'PIN이 필요합니다'), h('p', {}, '학생 기록은 민감한 내용이라 PIN을 확인한 뒤에만 열립니다. 먼저 설정에서 화면 잠금 PIN을 정해 주세요. (설정에서 PIN 확인을 끌 수도 있습니다.)'), h('a', { class: 'btn primary', href: '#/settings' }, '설정으로')));
      return;
    }
    if (!(await confirmPin(ctx, '학생 기록을 열려면 PIN을 입력하세요'))) { go('#/notes'); return; }
  }
  track('누가기록 타임라인 열기');

  let notes;
  try { notes = await listStudent(ctx, sid); } catch (e) { ctx.reportError(e, '누가기록 읽기'); return; }

  const today = dateStr();
  const f = { area: '', range: 'all', star: false, q: '' };
  const d = { range: 'term', checked: new Set(), text: null };
  let tab = 'line';
  const areaName = (id) => settings.areas.find((a) => a.id === id)?.name || '(없는 영역)';
  const areaIcon = (id) => settings.areas.find((a) => a.id === id)?.icon || '';

  let idle;
  const bump = () => { clearTimeout(idle); idle = setTimeout(() => { ctx.toast('오래 쓰지 않아 닫았습니다.'); go('#/notes'); }, IDLE_MS); };
  const evs = ['pointerdown', 'keydown', 'scroll'];
  evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
  bump();

  const idx = students.findIndex((s) => s.sid === sid);
  const nav = (i) => (students[i] ? `#/notes/${students[i].sid}` : null);
  const name = () => `${stu.number}번`;

  function inRange(kind) { const r = rangeOf(kind, today); return notes.filter((n) => (!r.from || n.date >= r.from) && (!r.to || n.date <= r.to)); }

  let shownNotes = [];
  const pk = createPicker({
    ctx, noun: '기록', ids: () => shownNotes.map((n) => n.id),
    message: (ids) => `${stu.number}번의 관찰 기록 ${ids.length}개를 지웁니다. 되돌릴 수 없습니다. 필요하면 먼저 CSV로 내려받으세요.`,
    again: (ids) => `정말 기록 ${ids.length}개를 지울까요? 종합의견 근거 자료가 사라집니다.`,
    remove: async (ids) => { for (const id of ids) { await deleteNote(ctx, id); notes = notes.filter((x) => x.id !== id); d.checked.delete(id); } },
    reload: async () => draw(),
  });

  function card(n) {
    const view = h('div', { class: 'note-card', dataset: { id: n.id } });
    const show = () => view.replaceChildren(
      h('div', { class: 'row small' }, h('strong', {}, n.date), h('span', {}, `${areaIcon(n.area)} ${areaName(n.area)}`), n.star ? h('span', { 'aria-label': '종합의견에 쓸 만함' }, '★') : null),
      h('p', { class: 'note-text' }, n.text),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'star' }, 'aria-pressed': String(!!n.star), onclick: async () => { try { await updateNote(ctx, n.id, { star: !n.star }); n.star = !n.star; draw(); } catch (e) { ctx.reportError(e, '★ 바꾸기'); } } }, n.star ? '★ 빼기' : '☆ 별표'),
        h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'edit' }, onclick: edit }, '고치기'),
        h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'del' }, onclick: async () => {
          if (!(await ask('이 기록을 지웁니다. 되돌릴 수 없습니다.', { ok: '지우기', danger: true }))) return;
          try { await deleteNote(ctx, n.id); notes = notes.filter((x) => x.id !== n.id); d.checked.delete(n.id); draw(); } catch (e) { ctx.reportError(e, '기록 지우기'); }
        } }, '지우기')));
    function edit() {
      const ta = h('textarea', { rows: '3', maxlength: String(TEXT_MAX), 'aria-label': '내용 고치기' }); ta.value = n.text;
      addDirty(() => ta.isConnected && ta.value !== n.text);   // 고치던 글
      const dt = h('input', { type: 'date', value: n.date, 'aria-label': '날짜' });
      const sel = h('select', { 'aria-label': '영역' }, ...settings.areas.map((a) => h('option', { value: a.id, selected: a.id === n.area }, a.name)));
      view.replaceChildren(ta, h('div', { class: 'row' }, dt, sel,
        h('button', { type: 'button', class: 'btn small primary', dataset: { act: 'edit-save' }, onclick: async () => {
          try { await updateNote(ctx, n.id, { text: ta.value, date: dt.value, area: sel.value }); Object.assign(n, { text: ta.value.trim().slice(0, TEXT_MAX), date: dt.value, area: sel.value }); draw(); } catch (e) { ctx.toast(e.message || '저장하지 못했습니다.', { type: 'warn' }); }
        } }, '저장'), h('button', { type: 'button', class: 'btn small ghost', onclick: show }, '취소')));
    }
    show();
    return view;
  }

  function lineTab() {
    const r = rangeOf(f.range, today);
    const rows = filterNotes(notes, { area: f.area, from: r.from, to: r.to, star: f.star, q: f.q });
    shownNotes = rows;
    pk.resetBoxes();
    const counts = countByArea(notes);
    const q = h('input', { type: 'search', id: 'note-q', placeholder: '글 검색', value: f.q, 'aria-label': '글 검색' });
    q.addEventListener('change', () => { f.q = q.value; draw(); });
    const body = [
      h('p', { class: 'small muted' }, `전체 ${notes.length}건 · ${settings.areas.map((a) => `${a.name} ${counts[a.id] || 0}`).join(' · ')}`),
      h('div', { class: 'row' },
        h('select', { id: 'note-f-area', 'aria-label': '영역 거르기', onchange: (e) => { f.area = e.target.value; draw(); } }, h('option', { value: '' }, '모든 영역'), ...settings.areas.map((a) => h('option', { value: a.id, selected: a.id === f.area }, a.name))),
        h('select', { id: 'note-f-range', 'aria-label': '기간', onchange: (e) => { f.range = e.target.value; draw(); } }, ...[['all', '전체 기간'], ['term', '최근 6개월'], ['month', '이번 달']].map(([v, t]) => h('option', { value: v, selected: v === f.range }, t))),
        h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'note-f-star', checked: f.star, onchange: (e) => { f.star = e.target.checked; draw(); } }), ' ★만'), q),
      pk.bar,
      rows.length ? h('div', { class: 'note-list', id: 'note-list' }, ...rows.map((n) => h('div', { class: 'row notice-pick-row' }, pk.box(n.id, n.date), card(n)))) : h('p', { class: 'muted', id: 'note-empty' }, notes.length ? '조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다.'),
    ];
    pk.sync();
    return body;
  }

  function draftTab() {
    const r = rangeOf(d.range, today);
    const rows = filterNotes(notes, { from: r.from, to: r.to });
    const ta = h('textarea', { id: 'draft-text', rows: '8', 'aria-label': '종합의견 초안 편집 칸', placeholder: '위에서 쓸 기록을 체크하고 "체크한 기록 가져오기"를 누르세요. 여기서 직접 고쳐 쓰세요.' });
    ta.value = d.text ?? '';
    const cnt = h('span', { class: 'muted small', id: 'draft-count' }, `${charCount(ta.value)}자`);
    addDirty(() => ta.isConnected && ta.value.trim() !== '');   // 저장되지 않는 초안: 나가면 사라지니 묻는다
    ta.addEventListener('input', () => { d.text = ta.value; cnt.textContent = `${charCount(ta.value)}자`; });
    const groups = groupByArea(rows, settings.areas);
    return [
      h('p', { class: 'muted small' }, '쓸 기록을 체크하면 영역 순서대로 이어 붙여 아래 칸에 넣어 줍니다. 문장을 만들거나 고쳐 주지 않으며, 아래 칸의 글은 저장되지 않습니다(화면을 나가면 사라지니 복사해 두세요). 기재 요령은 학교·교육청 지침을 확인하세요.'),
      h('div', { class: 'row' },
        h('select', { id: 'draft-range', 'aria-label': '기간', onchange: (e) => { d.range = e.target.value; draw(); } }, ...[['all', '전체 기간'], ['term', '최근 6개월'], ['month', '이번 달']].map(([v, t]) => h('option', { value: v, selected: v === d.range }, t))),
        h('button', { type: 'button', class: 'btn small', id: 'draft-star', onclick: () => { rows.filter((n) => n.star).forEach((n) => d.checked.add(n.id)); draw(); } }, '★ 모두 체크'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { d.checked.clear(); draw(); } }, '체크 해제')),
      groups.length ? h('div', { id: 'draft-groups' }, ...groups.map((g) => h('div', { class: 'draft-group' }, h('h3', {}, `${g.area.icon || ''} ${g.area.name}`),
        ...g.notes.map((n) => h('label', { class: 'draft-item' }, h('input', { type: 'checkbox', dataset: { id: n.id }, checked: d.checked.has(n.id), onchange: (e) => { if (e.target.checked) d.checked.add(n.id); else d.checked.delete(n.id); } }),
          ` ${n.star ? '★ ' : ''}${n.date} · ${n.text}`))))) : h('p', { class: 'muted' }, '이 기간에는 기록이 없습니다.'),
      h('button', { type: 'button', class: 'btn primary', id: 'draft-gather', onclick: () => { d.text = gatherDraft(notes, d.checked, settings.areas); draw(); } }, '체크한 기록 가져오기'),
      ta, h('div', { class: 'row' }, cnt,
        h('button', { type: 'button', class: 'btn', id: 'draft-copy', onclick: async () => { try { await navigator.clipboard.writeText(ta.value); ctx.toast('복사했습니다.'); } catch { ta.select(); ctx.toast('복사하지 못했습니다. 선택된 글을 직접 복사하세요.', { type: 'warn' }); } } }, '복사')),
    ];
  }

  async function exportCsv(all) {
    if (!(await ask(`${all ? '전체 학생' : `${stu.number}번`}의 관찰 기록을 CSV 파일로 내려받습니다. 학생에 관한 민감한 내용이 들어 있으니 안전한 곳에만 보관하세요.`, { ok: '내려받기' }))) return;
    try {
      const rows = all ? await listAll(ctx) : notes;
      const num = (x) => Number(x.slice(1));
      download(csvFileName(all ? 'notes_all' : `notes_${stu.number}`), toCsv(notesCsvRows(rows, num, areaName)));
      track('누가기록 내려받기');
    } catch (e) { ctx.reportError(e, '누가기록 내려받기'); }
  }

  function draw() {
    const prev = nav(idx - 1); const next = nav(idx + 1);
    box.replaceChildren(h('section', { class: 'card' },
      h('div', { class: 'section-head' },
        h('div', { class: 'row' }, prev ? h('a', { class: 'btn small', href: prev, 'aria-label': '이전 학생' }, iconEl('prev', 18)) : null, h('h2', { id: 'line-name' }, name()), next ? h('a', { class: 'btn small', href: next, 'aria-label': '다음 학생' }, iconEl('next', 18)) : null),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', onclick: () => box.classList.toggle('survey-blur') }, '가리기'),
          h('a', { class: 'btn small ghost', href: '#/notes' }, '빠른 기록'))),
      h('div', { class: 'row', role: 'tablist' },
        h('button', { type: 'button', class: `chip${tab === 'line' ? ' picked' : ''}`, id: 'tab-line', onclick: () => { tab = 'line'; draw(); } }, '타임라인'),
        h('button', { type: 'button', class: `chip${tab === 'draft' ? ' picked' : ''}`, id: 'tab-draft', onclick: () => { tab = 'draft'; draw(); } }, '종합의견 초안 도우미')),
      ...(tab === 'line' ? lineTab() : draftTab()),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small ghost', id: 'export-one', onclick: () => exportCsv(false) }, '이 학생 CSV'),
        h('button', { type: 'button', class: 'btn small ghost', id: 'export-all', onclick: () => exportCsv(true) }, '전체 학생 CSV'))));
  }
  draw();

  return () => { clearTimeout(idle); evs.forEach((e) => window.removeEventListener(e, bump)); };
}
