// 빠른 기록 #/notes (교사): 학생 격자에서 여러 명 선택 → 영역 → 글 → 저장. STAGE14.md 4절.
import { h, setTitle } from '../../core/ui.js';
import { listSince, getSettings } from './data.js';
import { staleStudents, notedOn, dateStr, addDays } from './model.js';
import { noteForm } from './mini.js';

export async function notesPage(el, _p, ctx) {
  setTitle('누가기록');
  const box = h('div', { id: 'notes-quick' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(box);
  let settings, roster, recent;
  const today = dateStr();
  const picked = new Set();
  let onlyStale = false;
  try {
    [settings, roster] = await Promise.all([getSettings(ctx), ctx.roster()]);
    recent = await listSince(ctx, addDays(today, -settings.staleDays));
  } catch (e) { return ctx.reportError(e, '누가기록 불러오기'); }
  const students = roster.filter((s) => s.active !== false);
  const sids = students.map((s) => s.sid);

  const grid = h('div', { class: 'chips note-grid', id: 'note-grid' });
  const staleBtn = h('button', { type: 'button', class: 'chip', id: 'note-stale', onclick: () => { onlyStale = !onlyStale; draw(); } });
  const form = noteForm(ctx, { settings, getSids: () => [...picked], onSaved: async (docs) => {
    docs.forEach((d) => recent.push({ sid: d.sid, date: d.date }));
    picked.clear(); draw();
  } });

  function draw() {
    const { last, stale } = staleStudents(sids, recent, today, settings.staleDays);
    const todayHas = notedOn(recent, today);
    staleBtn.textContent = `${onlyStale ? '✓ ' : ''}${settings.staleDays}일 넘게 기록 없음 ${stale.length}명`;
    staleBtn.classList.toggle('picked', onlyStale);
    grid.replaceChildren(...students.filter((s) => !onlyStale || stale.includes(s.sid)).map((s) => {
      const off = stale.includes(s.sid);
      return h('button', { type: 'button', class: `chip note-stu${picked.has(s.sid) ? ' picked' : ''}${off ? ' note-stale' : ''}`, 'aria-pressed': String(picked.has(s.sid)),
        dataset: { sid: s.sid }, title: last.has(s.sid) ? `마지막 기록 ${last.get(s.sid)}` : '기록 없음',
        onclick: () => { if (!picked.delete(s.sid)) picked.add(s.sid); draw(); } },
      `${todayHas.has(s.sid) ? '● ' : ''}${s.number}`);
    }));
    links.replaceChildren(...[...picked].sort().map((sid) => h('a', { class: 'btn small', href: `#/notes/${sid}` }, `${Number(sid.slice(1))}번 타임라인`)));
    info.textContent = picked.size ? `${picked.size}명 선택: ${[...picked].sort().map((x) => Number(x.slice(1))).join(', ')}번` : '학생을 눌러 고르세요(여러 명 가능).';
  }
  const info = h('p', { class: 'small', id: 'note-picked' });
  const links = h('div', { class: 'chips', id: 'note-open-line' });
  box.replaceChildren(
    h('section', { class: 'card' },
      h('div', { class: 'section-head' }, h('h2', {}, '누가기록'), h('div', { class: 'row' },
        h('a', { class: 'btn small', href: '#/notes/q', id: 'note-phone' }, '휴대폰 화면'),
        h('button', { type: 'button', class: 'btn small', id: 'note-hide', onclick: () => box.classList.toggle('survey-blur') }, '화면 가리기'))),
      h('p', { class: 'muted small' }, '교사만 볼 수 있는 기록입니다. 학생·학부모에게는 보이지 않고 외부 AI로 보내지 않습니다. ● = 오늘 기록 있음, 연한 칸 = 오래 기록 없음.'),
      students.length ? null : h('p', { class: 'muted' }, '학생 명단이 비어 있습니다. 먼저 명단을 만드세요.'),
      h('div', { class: 'row', style: 'margin-bottom:.8rem' }, staleBtn), grid, info),
    h('section', { class: 'card' }, form.el),
    h('p', { class: 'muted small' }, '학생을 고르면 아래에 그 학생의 타임라인 링크가 나옵니다.'),
    links);
  draw();
}
