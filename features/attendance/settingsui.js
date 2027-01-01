// 설정 화면 카드: 출결 학기 기간·교시 수·누적 결석 경고 기준. STAGE13.md 8-1절.
import { h } from '../../core/ui.js';
import { getSettings, saveSettings } from './data.js';
import { DEFAULT_SETTINGS, normSettings } from './model.js';

export function attendanceSettingsCard(ctx) {
  const f = {};
  const num = (key, label, lo, hi) => {
    f[key] = h('input', { type: 'number', min: String(lo), max: String(hi), id: `att-set-${key}`, 'aria-label': label });
    return h('label', { class: 'block small' }, `${label} (${lo}~${hi}, 기본 ${DEFAULT_SETTINGS[key]}) `, f[key]);
  };
  const date = (id, label) => { f[id] = h('input', { type: 'date', id: `att-set-${id}`, 'aria-label': label }); return h('label', { class: 'small' }, `${label} `, f[id]); };
  f.lateToAbsent = h('input', { type: 'checkbox', id: 'att-set-l2a' });
  const fill = (s) => {
    for (const k of ['periods', 'streak', 'unexcused', 'total', 'totalCaution', 'late']) f[k].value = String(s[k]);
    s.terms.forEach((t, i) => { f[`s${i}`].value = t.start; f[`e${i}`].value = t.end; });
    f.lateToAbsent.checked = s.lateToAbsent;
  };
  const row = (i) => h('div', { class: 'row wrap' }, h('strong', {}, `${i + 1}학기`), date(`s${i}`, '시작'), date(`e${i}`, '끝(종업식 날)'));
  const box = h('section', { class: 'card', id: 'attendance-settings' }, h('h2', {}, '출결'),
    h('p', { class: 'muted small' }, '학기 기간 밖(방학)은 수업일에서 빠집니다. 재량휴업일·개교기념일은 일정 달력에 업무 "휴업"으로 등록하면 자동으로 빠집니다. 공휴일·주말은 자동입니다.'),
    row(0), row(1), num('periods', '하루 교시 수', 4, 8),
    h('h3', {}, '누적 결석 경고 기준'),
    h('p', { class: 'muted small' }, '학교 규정이 아니라 교사가 정하는 참고 기준입니다(기본값은 임시값). 출석인정은 세지 않습니다.'),
    num('streak', '연속 결석(일) 이상이면 경고', 1, 30), num('unexcused', '미인정 결석 누적(일) 이상이면 경고', 1, 100),
    num('total', '결석 누적(일) 이상이면 경고', 1, 200), num('totalCaution', '결석 누적(일) 이상이면 주의', 1, 200),
    num('late', '지각·조퇴·결과 누적(회) 이상이면 경고', 1, 200),
    h('label', { class: 'block small' }, f.lateToAbsent, ' 통계표에 "지각·조퇴·결과 3회 = 결석 1일" 환산 열 보이기 (학교 규정을 확인한 뒤 켜세요)'));
  getSettings(ctx).then(fill).catch((e) => ctx.reportError(e, '출결 설정 읽기'));
  box.append(h('button', { type: 'button', class: 'btn primary', id: 'att-set-save', onclick: async () => {
    const s = normSettings({ terms: [0, 1].map((i) => ({ start: f[`s${i}`].value, end: f[`e${i}`].value })), periods: f.periods.value, streak: f.streak.value, unexcused: f.unexcused.value,
      total: f.total.value, totalCaution: f.totalCaution.value, late: f.late.value, lateToAbsent: f.lateToAbsent.checked });
    try { await saveSettings(ctx, s); fill(s); ctx.toast('출결 설정을 저장했습니다.'); } catch (e) { ctx.reportError(e, '출결 설정 저장'); }
  } }, '출결 설정 저장'));
  return box;
}
