// 설정: 학급 이름·학년·반·과목별 교과서·학년도(settings/app), AI 채점 사용량, 명단 CSV 내려받기
import { h, setTitle } from './ui.js';
import { subTabs } from './subtabs.js';
import { loadRoster } from './roster.js';
import { toCsv, rosterRows, csvFileName, download } from './backup.js';
import { track } from './errors.js';
import { loadUsage } from './aigrade.js';
import { lockSettingsCard } from './lock.js';
import { themeSettingsCard } from './theme.js';
import { paletteSettingsCard } from './classtheme.js';
import { shortcutEditorCard } from './shortcuts.js';
import { fontSettingsCard } from './fontsize.js';
import { iconColsCard } from './iconcols.js';
import { gcalSettingsCard } from './gcal.js';
import { mealSettingsCard } from './meal.js';
import { privacySettingsCard, loadNotice } from './privacy.js';
import { surveySettingsCard } from '../features/survey/settingsui.js';
import { notesSettingsCard } from '../features/notes/settingsui.js';
import { attendanceSettingsCard } from '../features/attendance/settingsui.js';
import { loadPacing, pacingNeeded } from '../features/assessment/scope.js';
import { pacingShareCard } from '../features/assessment/pacingshare.js';
import { booksFor, bookLabel, pickBook } from '../features/assessment/model.js';

const BOOK_SUBJECTS = ['국어', '수학', '사회', '과학', '영어'];

export async function settingsPage(el, _p, ctx) {
  setTitle('설정');
  const { F, db } = ctx;
  let s = {};
  try { s = (await F.getDoc(F.doc(db, 'settings/app'))).data() || {}; } catch (e) { ctx.reportError(e, '설정 읽기'); }

  const privacyNotice = await loadNotice(ctx);
  const className = h('input', { type: 'text', value: s.className || '', maxlength: '20', placeholder: '예: 6학년 1반' });
  // 학년·반은 아직 없을 수 있다(비워 둬도 앱은 그대로 동작). 학년을 고르면 그 학년에 맞는 교과서만 보인다
  const gradeSel = h('select', { id: 'set-grade', 'aria-label': '학급 학년' }, h('option', { value: '' }, '(아직 없음)'),
    ...[3, 4, 5, 6].map((g) => h('option', { value: String(g), selected: Number(s.grade) === g }, `${g}학년`)));
  const classNo = h('input', { type: 'number', id: 'set-classno', 'aria-label': '학급 반', value: s.classNo ? String(s.classNo) : '', min: '1', max: '30', placeholder: '예: 1' });
  const books = { ...(s.textbooks || {}) };   // { 수학: { publisher, key } }
  const bookBox = h('div', { id: 'set-books' }, h('p', { class: 'muted small' }, '교과서 목록 확인 중…'));
  let pacingIndex = null;
  function drawBooks() {
    if (!pacingIndex) { bookBox.replaceChildren(pacingNeeded((ix) => { pacingIndex = ix; drawBooks(); })); return; }
    const g = Number(gradeSel.value) || null;
    bookBox.replaceChildren(...BOOK_SUBJECTS.map((subj) => {
      const cur = pickBook(pacingIndex, subj, g, books[subj]);
      const list = booksFor(pacingIndex, subj, g);
      const sel = h('select', { 'aria-label': `${subj} 교과서`, 'data-subject': subj, onchange: (e) => {
        const [pub, ...k] = e.currentTarget.value.split('|');
        if (e.currentTarget.value) books[subj] = { publisher: pub, key: k.join('|') }; else delete books[subj];
      } }, h('option', { value: '' }, '(아직 고르지 않음)'),
      ...list.map((b) => h('option', { value: `${b.publisher}|${b.key}`, selected: !!cur && cur.publisher === b.publisher && cur.key === b.key }, bookLabel(b))));
      return h('label', { class: 'block' }, `${subj} 교과서`, sel);
    }));
  }
  loadPacing(ctx).then((ix) => { pacingIndex = ix; drawBooks(); });
  gradeSel.addEventListener('change', () => {   // 학년이 바뀌어 없어진 교과서는 같은 출판사의 다른 저자로, 그것도 없으면 비움
    const g = Number(gradeSel.value) || null;
    if (pacingIndex) for (const subj of Object.keys(books)) { const c = pickBook(pacingIndex, subj, g, books[subj]); if (c) books[subj] = { publisher: c.publisher, key: c.key }; else delete books[subj]; }
    drawBooks();
  });
  const year = h('input', { type: 'number', value: String(s.year || new Date().getFullYear()), min: '2020', max: '2100' });
  const pexp = h('input', { type: 'date', value: s.parentExpiry || '', 'aria-label': '학부모 코드 만료일', id: 'parent-expiry' });
  const save = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    try {
      const grade = Number(gradeSel.value) || null;
      const no = Number(classNo.value) || null;
      // 학급 이름을 비워 두고 학년·반을 정했으면 "N학년 M반"으로 채운다
      let name = className.value.trim();
      if (!name && grade) { name = `${grade}학년${no ? ` ${no}반` : ''}`; className.value = name; }
      const textbooks = {};
      for (const subj of BOOK_SUBJECTS) { const c = pacingIndex ? pickBook(pacingIndex, subj, grade, books[subj]) : null; if (c) textbooks[subj] = { publisher: c.publisher, key: c.key }; else if (!pacingIndex && books[subj]) textbooks[subj] = books[subj]; }
      const next = { className: name, grade, classNo: no, textbooks, year: Number(year.value), parentExpiry: pexp.value || null };
      await F.setDoc(F.doc(db, 'settings/app'), next, { merge: true });
      Object.assign(s, next);
      document.getElementById('brand').textContent = next.className || '우리 반';
      ctx.toast('저장했습니다.');
    } catch (e) { ctx.reportError(e, '설정 저장'); }
  } }, '저장');

  const exportBtn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    try {
      const students = await loadRoster(ctx, { fresh: true });
      if (!students.length) return ctx.toast('명단이 비어 있습니다.', { type: 'warn' });
      download(csvFileName('roster'), toCsv(rosterRows(students)));
      track('명단 CSV 내려받기');
    } catch (e) { ctx.reportError(e, '명단 CSV'); }
  } }, '명단 CSV 내려받기');

  // ----- AI 채점 -----
  const aiCfg = ctx.cfg?.ai || { enabled: false, monthlyLimit: 300 };
  const usage = h('p', { id: 'ai-usage-settings' }, aiCfg.enabled ? '이번 달 사용량 확인 중…' : 'AI 채점이 아직 설정되지 않았습니다. INSTALL.md 10절대로 GEMINI_API_KEY를 넣고 다시 배포하세요.');
  if (aiCfg.enabled) loadUsage(ctx).then((n) => { usage.textContent = `이번 달 AI ${n}/${aiCfg.monthlyLimit}회 (묶음 1번 = 답안 최대 4개)`; }).catch((e) => ctx.reportError(e, 'AI 사용량'));

  // 학생 명단은 표가 커서 화면은 따로 두고(#/roster) 여기서 연다. 왼쪽 메뉴에는 없다
  const rosterN = h('p', { id: 'set-roster-n' }, '학생 수 확인 중…');
  loadRoster(ctx).then((rows) => { const on = rows.filter((r) => r.active).length; rosterN.textContent = rows.length ? `활성 학생 ${on}명${rows.length > on ? ` · 비활성 ${rows.length - on}명` : ''}` : '아직 명단이 없습니다. 명단을 열어 학생 수를 입력하세요.'; })
    .catch((e) => { rosterN.textContent = ''; ctx.reportError(e, '명단 읽기'); });

  const sec = {
    roster: h('section', { class: 'card', id: 'set-roster' }, h('h2', {}, '학생 명단'), rosterN,
      h('p', { class: 'muted small' }, '번호·성별, 학생 비밀번호, 학부모 코드, 비활성·삭제를 관리합니다.'),
      h('a', { class: 'btn primary', href: '#/roster' }, '학생 명단 열기')),
    cls: h('section', { class: 'card' }, h('h2', {}, '학급'),
      h('label', { class: 'block' }, '학급 이름', className),
      h('label', { class: 'block' }, '학년', gradeSel),
      h('label', { class: 'block' }, '반', classNo, h('span', { class: 'muted small' }, ' 아직 학년·반이 없으면 비워 두세요. 나중에 정하면 됩니다.')),
      h('label', { class: 'block' }, '학년도', year),
      h('h3', {}, '과목별 교과서'),
      h('p', { class: 'muted small' }, '우리 반이 쓰는 교과서를 고르면 단원평가 출제 범위가 그 교과서의 차시로 자동으로 열립니다. 고르지 않아도 됩니다.'),
      bookBox,
      h('label', { class: 'block' }, '학부모 코드 만료일', pexp, h('span', { class: 'muted small' }, ' 비워 두면 다음 2월 말. 이미 발급한 코드는 "재발급" 때부터 새 날짜가 적용됩니다.')),
      save),
    shortcuts: shortcutEditorCard(ctx),
    iconcols: iconColsCard(),
    theme: themeSettingsCard(),
    palette: paletteSettingsCard(ctx, s.palette),
    font: fontSettingsCard(),
    lock: lockSettingsCard(ctx),
    pacing: pacingShareCard(ctx),
    gcal: gcalSettingsCard(ctx, s.gcalCalendars || []),
    meal: mealSettingsCard(ctx, s.meal),
    att: attendanceSettingsCard(ctx),
    survey: surveySettingsCard(ctx),
    notes: notesSettingsCard(ctx),
    privacy: privacySettingsCard(ctx, privacyNotice),
    ai: h('section', { class: 'card' }, h('h2', {}, 'AI 채점'), usage,
      h('p', { class: 'muted small' }, 'Gemini 무료 구간에서는 보낸 내용이 Google 제품 개선에 쓰일 수 있습니다. 그래서 학생 번호는 보내지 않습니다. 이름이 적힌 답안은 AI 채점에 넣지 말고, 학생에게 답안에 이름을 쓰지 않도록 안내해 주세요. (처리방침에도 이 내용이 나옵니다)')),
    backup: h('section', { class: 'card' }, h('h2', {}, '백업'),
      h('p', { class: 'muted' }, '학기마다 내려받아 보관하세요. 엑셀에서 바로 열 수 있습니다. 성적·공지·알림장·출결 등 나머지 자료는 "학기 말 정리"의 백업에서 한꺼번에 받습니다.'),
      h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#/term-end', id: 'set-backup-all' }, '모든 자료 백업하러 가기'), h('a', { class: 'btn', href: '#/restore', id: 'set-restore' }, '백업 파일로 복원'), exportBtn)),
  };
  // 열여섯 구역을 네 묶음 탭으로 나눈다. 고른 묶음의 내용만 보인다
  const tabs = subTabs([
    { id: 'class', label: '학급', nodes: [sec.roster, sec.cls, sec.meal, sec.att, sec.survey, sec.notes] },
    { id: 'screen', label: '화면', nodes: [sec.shortcuts, sec.iconcols, sec.theme, sec.palette, sec.font] },
    { id: 'secure', label: '연동·보안', nodes: [sec.lock, sec.pacing, sec.gcal, sec.privacy, sec.ai] },
    { id: 'backup', label: '백업', nodes: [sec.backup] },
  ], { key: 'settings', label: '설정 묶음' });
  el.append(...tabs, h('p', { class: 'muted small' }, `버전 ${ctx.cfg?.version || 'dev'}`));
}
