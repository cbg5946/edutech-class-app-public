// 설정 화면 카드: 누가기록 영역 이름·키워드·PIN·기준 일수. STAGE14.md 3·4·5절.
import { h } from '../../core/ui.js';
import { getSettings, saveSettings } from './data.js';
import { normSettings, newAreaId, AREAS_MAX } from './model.js';
import { DEFAULT_KEYWORDS, KEYWORDS_PER_AREA, SENTENCE_MAX, keywordLine, parseKeyword } from './keywords.js';
import { ask } from '../../core/ask.js';

export function notesSettingsCard(ctx) {
  let s = normSettings(null);
  const box = h('div', { id: 'notes-set-areas' });
  const pin = h('input', { type: 'checkbox', id: 'notes-set-pin' });
  const stale = h('input', { type: 'number', min: '7', max: '365', id: 'notes-set-stale', 'aria-label': '기록 없음 기준 일수' });
  const msg = h('p', { class: 'muted small', id: 'notes-set-msg' });

  function readBack() {   // 화면 입력 → s
    const areas = [...box.querySelectorAll('[data-area-row]')].map((row) => ({ id: row.dataset.areaRow, name: row.querySelector('.n-name').value, icon: row.querySelector('.n-icon').value }));
    const keywords = {};
    box.querySelectorAll('[data-area-row]').forEach((row) => { keywords[row.dataset.areaRow] = row.querySelector('.n-keys').value.split('\n').map(parseKeyword).filter(Boolean); });
    return { areas, keywords, pinGate: pin.checked, staleDays: stale.value };
  }
  function draw() {
    pin.checked = s.pinGate; stale.value = String(s.staleDays);
    box.replaceChildren(...s.areas.map((a, i) => h('div', { class: 'card', dataset: { areaRow: a.id } },
      h('div', { class: 'row' },
        h('input', { class: 'n-icon', value: a.icon, maxlength: '4', size: '3', 'aria-label': '아이콘' }),
        h('input', { class: 'n-name', value: a.name, maxlength: '12', 'aria-label': '영역 이름' }),
        h('button', { type: 'button', class: 'btn small ghost', disabled: i === 0, 'aria-label': '위로', onclick: () => { s = readNorm(); [s.areas[i - 1], s.areas[i]] = [s.areas[i], s.areas[i - 1]]; draw(); } }, '↑'),
        h('button', { type: 'button', class: 'btn small ghost', disabled: s.areas.length <= 1, 'aria-label': '영역 빼기', onclick: async () => {
          if (!(await ask(`'${a.name}' 영역을 목록에서 뺍니다. 이미 쓴 기록은 지워지지 않고 '(없는 영역)'으로 보입니다.`))) return;
          s = readNorm(); s.areas = s.areas.filter((x) => x.id !== a.id); draw();
        } }, '빼기')),
      h('textarea', { class: 'n-keys', rows: '6', 'aria-label': `${a.name} 키워드`, placeholder: '발표: 수업 시간에 자신의 생각을 또렷하게 발표함.' }, (s.keywords[a.id] || []).map(keywordLine).join('\n')),
      Object.hasOwn(DEFAULT_KEYWORDS, a.id) ? h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'keys-default' }, onclick: async (e) => {
        const ta = e.currentTarget.parentElement.querySelector('.n-keys');
        if (await ask(`'${a.name}' 키워드를 처음 문장으로 되돌립니다. 이 칸에 고쳐 쓴 키워드는 사라집니다.`, { ok: '되돌리기' })) ta.value = DEFAULT_KEYWORDS[a.id].map(keywordLine).join('\n');
      } }, '처음 키워드로') : null)),
    h('button', { type: 'button', class: 'btn small', id: 'notes-set-add', disabled: s.areas.length >= AREAS_MAX, onclick: () => {
      s = readNorm(); s.areas.push({ id: newAreaId(s.areas), name: '새 영역', icon: '' }); draw();
    } }, '＋ 영역 추가'));
  }
  const readNorm = () => { const r = readBack(); const out = normSettings({ ...r, areas: r.areas.map((a) => ({ ...a, name: a.name || '영역' })) }); return out; };
  const save = h('button', { type: 'button', class: 'btn primary', id: 'notes-set-save', disabled: true, onclick: async () => {
    try { s = await saveSettings(ctx, readNorm()); draw(); ctx.toast('저장했습니다.'); } catch (e) { ctx.reportError(e, '누가기록 설정 저장'); }
  } }, '누가기록 설정 저장');
  // 저장된 값을 읽은 뒤에만 고치게 한다. 기본값을 먼저 그리면 그 사이에 고친 글이 다시 그릴 때 사라진다
  getSettings(ctx).then((v) => { s = v; draw(); save.disabled = false; }).catch((e) => ctx.reportError(e, '누가기록 설정 읽기'));
  return h('section', { class: 'card', id: 'notes-settings' }, h('h2', {}, '누가기록'),
    h('p', { class: 'muted small' }, `영역 이름과 키워드를 정합니다. 키워드는 한 줄에 하나씩 "키워드: 문장"으로 적습니다(문장 ${SENTENCE_MAX}자 이내, 영역마다 최대 ${KEYWORDS_PER_AREA}개). 학생 이름은 적지 마세요. 영역을 바꿔도 이미 쓴 기록은 그대로 이어집니다.`),
    box,
    h('label', { class: 'block small' }, pin, ' 학생별 타임라인을 열 때마다 PIN 확인'),
    h('label', { class: 'block small' }, '기록이 없는 학생을 표시하는 기준(일) ', stale),
    save, msg);
}
