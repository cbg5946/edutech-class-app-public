// 교사용 알림장 #/diary: 날짜 하나를 쓴다. 저장은 임시저장(학생·학부모에게 안 보임), "공개"를 눌러야 보인다.
// 전날 알림장 복사, 자주 쓰는 항목, 그날 일정(읽기 전용 참고). STAGE15.md
import { h, kids, setTitle } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { addDirty } from '../../core/dirty.js';
import { getDay, saveDay, deleteDay, getPrevDay, watchRecent, getEvents, getPresets, savePresets, listAllDays } from './data.js';
import { CATS, LIMITS, todayStr, addDays, validDate, dateLabel, newId, cleanItems, copyItems, diaryCsvRows } from './model.js';
import { toCsv, csvFileName, download } from '../../core/backup.js';
import { ask, askText } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import { iconEl } from '../../core/icons.js';

export function diaryTeacherPage(el, _p, ctx) {
  setTitle('알림장');
  let date = todayStr();
  let items = [];
  let published = false;
  let exists = false;
  let dirty = false;
  let presets = [];
  let token = 0;   // 날짜를 빨리 바꿀 때 늦게 온 응답을 버린다

  const head = h('div', { class: 'row' });
  const evBox = h('p', { class: 'muted small', id: 'diary-events' });
  const list = h('div', { id: 'diary-items' });
  const presetBox = h('div', { class: 'row', id: 'diary-presets' });
  const status = h('span', { class: 'badge', id: 'diary-status' });
  const err = h('p', { class: 'warn-text', id: 'diary-error', role: 'alert' });
  const recent = h('div', { class: 'notice-list', id: 'diary-recent' });
  const barSlot = h('div', { id: 'diary-pickbar' });

  addDirty(() => dirty);   // 경로 표시줄을 눌러 나갈 때도 묻는다
  const mark = () => { dirty = true; };
  const confirmLeave = async () => !dirty || (await ask('저장하지 않은 내용이 있습니다. 그래도 옮길까요?', { ok: '옮기기', cancel: '계속 쓰기' }));

  function drawStatus() {
    status.textContent = published ? '공개 중' : exists ? '임시저장(학생·학부모에게 안 보임)' : '새 알림장';
    status.className = `badge ${published ? 'st-공개' : ''}`;
    // 공개 중에 임시저장을 누르면 학생·학부모 화면에서 사라지므로, 공개 중에는 '공개 취소'로만 내린다
    draftBtn.hidden = published;
    unpubBtn.hidden = !published;
    pubBtn.textContent = published ? '고친 내용 저장(공개 중)' : '공개(저장)';
  }
  function drawItems() {
    list.replaceChildren(...kids(
      ...items.map((it, i) => h('div', { class: 'dy-row row', 'data-i': String(i) },
        h('select', { class: 'dy-cat', 'aria-label': `항목 ${i + 1} 분류`, onchange: (e) => { it.cat = e.target.value; mark(); } },
          CATS.map((c) => h('option', { value: c.id, selected: it.cat === c.id }, `${c.icon} ${c.name}`))),
        h('input', { type: 'text', class: 'dy-text', maxlength: String(LIMITS.text), value: it.text, placeholder: '내용', 'aria-label': `항목 ${i + 1} 내용`, oninput: (e) => { it.text = e.target.value; mark(); } }),
        h('button', { type: 'button', class: 'btn small ghost', disabled: i === 0, 'aria-label': '위로', onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; mark(); drawItems(); } }, '↑'),
        h('button', { type: 'button', class: 'btn small danger', 'aria-label': `항목 ${i + 1} 지우기`, onclick: () => { items.splice(i, 1); mark(); drawItems(); } }, '✕'))),
      !items.length ? h('p', { class: 'muted' }, '아래 버튼으로 항목을 추가하세요.') : null,
      h('div', { class: 'row' }, ...CATS.map((c) => h('button', { type: 'button', class: 'btn small', 'data-add': c.id, disabled: items.length >= LIMITS.items, onclick: () => { items.push({ id: newId(items), cat: c.id, text: '' }); mark(); drawItems(); list.querySelector('.dy-row:last-of-type .dy-text')?.focus(); } }, `＋ ${c.icon} ${c.name}`)))));
  }
  function drawPresets() {
    presetBox.replaceChildren(...kids(
      h('span', { class: 'muted small' }, '자주 쓰는 항목:'),
      ...presets.map((p) => h('span', { class: 'row', style: 'gap:.15rem' },
        h('button', { type: 'button', class: 'btn small', 'data-preset': p, disabled: items.length >= LIMITS.items, onclick: () => { items.push({ id: newId(items), cat: 'prep', text: p }); mark(); drawItems(); } }, p),
        h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${p} 목록에서 빼기`, onclick: async () => { presets = await savePresets(ctx, presets.filter((x) => x !== p)).catch((e) => { ctx.reportError(e, '자주 쓰는 항목'); return presets; }); drawPresets(); } }, '✕'))),
      h('button', { type: 'button', class: 'btn small ghost', id: 'preset-save', onclick: async () => {
        const t = await askText('자주 쓰는 항목으로 저장할 내용(예: 급식 우유 가져오기)');
        if (!t?.trim()) return;
        try { presets = await savePresets(ctx, [...presets, t]); drawPresets(); } catch (e) { ctx.reportError(e, '자주 쓰는 항목 저장'); }
      } }, '＋ 항목 저장')));
  }
  function drawHead() {
    const go = async (d) => { if (validDate(d) && await confirmLeave()) load(d); else drawHead(); };
    head.replaceChildren(
      h('button', { type: 'button', class: 'btn small', id: 'diary-prev', 'aria-label': '전날', onclick: () => go(addDays(date, -1)) }, iconEl('prev', 18)),
      h('input', { type: 'date', id: 'diary-date', value: date, 'aria-label': '날짜', onchange: (e) => go(e.target.value) }),
      h('button', { type: 'button', class: 'btn small', id: 'diary-next', 'aria-label': '다음날', onclick: () => go(addDays(date, 1)) }, iconEl('next', 18)),
      h('button', { type: 'button', class: 'btn small ghost', id: 'diary-today', onclick: () => go(todayStr()) }, '오늘'),
      h('b', { id: 'diary-label' }, dateLabel(date)), status);
  }
  async function load(d) {
    const my = ++token;
    date = d; dirty = false; err.textContent = '';
    drawHead();
    evBox.textContent = '';
    const [day, evs] = await Promise.all([getDay(ctx, d), getEvents(ctx, d).catch(() => [])]).catch((e) => { ctx.reportError(e, '알림장 읽기'); return [null, []]; });
    if (my !== token) return;
    exists = !!day; published = !!day?.published;
    items = (day?.items || []).map((i) => ({ ...i }));
    evBox.textContent = evs.length ? `이 날 일정: ${evs.map((e) => `${e.time ? `${e.time} ` : ''}${e.title}`).join(' · ')}` : '이 날 등록된 일정이 없습니다.';
    drawStatus(); drawItems();
  }

  async function persist(pub, withdraw = false) {
    err.textContent = '';
    const clean = cleanItems(items);
    if (pub && !clean.length) { err.textContent = '공개하려면 항목을 하나 이상 적어 주세요.'; return; }
    try {
      items = await saveDay(ctx, date, clean, pub);
      exists = true; published = pub; dirty = false;
      track(pub ? '알림장 공개' : withdraw ? '알림장 공개 취소' : '알림장 임시저장');
      ctx.toast(pub ? '공개했습니다. 학생·학부모 화면에 보입니다.' : withdraw ? '공개를 취소했습니다. 이제 학생·학부모에게 안 보입니다.' : '임시저장했습니다(학생·학부모에게 안 보임).');
      drawStatus(); drawItems();
    } catch (e) { err.textContent = '저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.'; ctx.reportError(e, '알림장 저장'); }
  }

  const draftBtn = h('button', { type: 'button', class: 'btn', id: 'diary-draft', onclick: () => persist(false) }, '임시저장');
  const pubBtn = h('button', { type: 'button', class: 'btn primary', id: 'diary-publish', onclick: () => persist(true) }, '공개(저장)');
  const unpubBtn = h('button', { type: 'button', class: 'btn ghost', id: 'diary-unpublish', hidden: true, onclick: () => persist(false, true) }, '공개 취소');
  const copyBtn = h('button', { type: 'button', class: 'btn', id: 'diary-copy', onclick: async () => {
    try {
      const prev = await getPrevDay(ctx, date);
      if (!prev?.items?.length) return ctx.toast('복사할 이전 알림장이 없습니다.');
      if (items.length && !(await ask(`지금 적은 항목을 지우고 ${dateLabel(prev.date)} 알림장으로 바꿉니다.`, { ok: '바꾸기', danger: true }))) return;
      items = copyItems(prev.items); mark(); drawItems();
      ctx.toast(`${dateLabel(prev.date)} 알림장을 복사했습니다.`);
    } catch (e) { ctx.reportError(e, '이전 알림장 복사'); }
  } }, '이전 알림장 복사');

  el.append(
    h('div', { class: 'section-head' }, h('h1', {}, '알림장')),
    h('p', { class: 'muted small' }, '날짜별로 한 장씩 씁니다. "임시저장"은 선생님만 보이고, "공개"를 눌러야 학생·학부모 화면에 나옵니다.'),
    h('section', { class: 'card' }, head, evBox, list, presetBox,
      h('div', { class: 'row' }, copyBtn,
        draftBtn, pubBtn, unpubBtn,
        h('button', { type: 'button', class: 'btn ghost danger', id: 'diary-del', onclick: async () => {
          if (!exists) { items = []; dirty = false; return drawItems(); }
          if (!(await ask(`${dateLabel(date)} 알림장을 지웁니다.`, { ok: '지우기', danger: true }))) return;
          try { await deleteDay(ctx, date); exists = false; published = false; items = []; dirty = false; drawStatus(); drawItems(); ctx.toast('지웠습니다.'); } catch (e) { ctx.reportError(e, '알림장 삭제'); }
        } }, '삭제')),
      err),
    h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, '최근 알림장'),
      h('button', { type: 'button', class: 'btn ghost', id: 'diary-csv', onclick: async () => {
        try {
          const rows = diaryCsvRows(await listAllDays(ctx));
          if (rows.length < 2) return ctx.toast('내려받을 알림장이 없습니다.', { type: 'warn' });
          download(csvFileName('diary_all'), toCsv(rows));
          track('알림장 CSV 내려받기');
        } catch (e) { ctx.reportError(e, '알림장 내려받기'); }
      } }, '전체 내려받기(CSV)')), barSlot, recent));

  let recentDays = [];
  const pk = createPicker({
    ctx, noun: '알림장', ids: () => recentDays.map((d) => d.date),
    message: (ids) => `알림장 ${ids.length}개를 지웁니다. 되돌릴 수 없습니다.`,
    remove: async (ids) => { for (const d of ids) await deleteDay(ctx, d); if (ids.includes(date)) load(date); },
    reload: async () => {},
  });
  barSlot.append(pk.bar);
  const off = watchRecent(ctx, (days) => {
    recentDays = days;
    pk.resetBoxes();
    recent.replaceChildren(...(days.length ? days.map((d) => h('div', { class: 'row notice-pick-row' }, pk.box(d.date, dateLabel(d.date)),
      h('button', { type: 'button', class: 'notice-item', 'data-day': d.date, onclick: async () => { if (await confirmLeave()) load(d.date); } },
        h('span', { class: 'ni-title' }, dateLabel(d.date)),
        h('span', { class: 'ni-meta muted small' }, `${d.items.length}개 · ${catSummary(d.items)}`),
        h('span', { class: `badge ${d.published ? 'st-공개' : ''}` }, d.published ? '공개' : '임시저장')))) : [h('p', { class: 'muted' }, '아직 쓴 알림장이 없습니다.')]));
    pk.sync();
  });
  const warn = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', warn);
  getPresets(ctx).then((p) => { presets = p; drawPresets(); }).catch((e) => ctx.reportError(e, '자주 쓰는 항목 읽기'));
  drawPresets();
  load(date);
  return () => { off(); window.removeEventListener('beforeunload', warn); token += 1; };
}

const catSummary = (items) => CATS.map((c) => [c.name, items.filter((i) => i.cat === c.id).length]).filter(([, n]) => n).map(([n, c]) => `${n} ${c}`).join(' · ');
