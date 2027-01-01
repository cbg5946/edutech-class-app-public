// 설정 화면 카드: 교우 관계 조사 기준값 + 긴급 신호 휴대폰 알림. STAGE12.md 8·9절.
import { h } from '../../core/ui.js';
import { pushState, enablePush, disablePush, pushSupported } from '../../core/push.js';
import { permissionHelp } from '../../core/pushhelp.js';
import { getSettings, saveSettings } from './data.js';
import { DEFAULT_SETTINGS, normSettings } from './signals.js';

export function surveySettingsCard(ctx) {
  const f = {};
  const num = (key, label, lo, hi, help) => {
    f[key] = h('input', { type: 'number', min: String(lo), max: String(hi), id: `sv-set-${key}`, 'aria-label': label });
    return h('label', { class: 'block small' }, `${label} (${lo}~${hi}, 기본 ${DEFAULT_SETTINGS[key]}) `, f[key], help ? h('span', { class: 'muted' }, ` ${help}`) : null);
  };
  f.mode = h('select', { id: 'sv-set-mode', 'aria-label': '기준 방식' }, h('option', { value: 'fixed' }, '고정 기준(합계 점수)'), h('option', { value: 'relative' }, '상대 기준(학급에서 가장 낮은 N명)'));
  f.extraSignal = h('select', { id: 'sv-set-extra', 'aria-label': '교실 분위기 신호' }, h('option', { value: 'orange' }, '가장 낮은 답이면 "관심 필요"로 표시'), h('option', { value: 'off' }, '표시하지 않음(분석 화면에서 평균만 보기)'));
  f.pinGate = h('input', { type: 'checkbox', id: 'sv-set-pin' });
  f.showHelpLine = h('input', { type: 'checkbox', id: 'sv-set-help' });
  const fill = (s) => {
    for (const k of ['pickMax', 'lowTotal', 'dropBy', 'lowBelong', 'minGapDays', 'relativeN']) f[k].value = String(s[k]);
    f.mode.value = s.mode; f.extraSignal.value = s.extraSignal; f.pinGate.checked = s.pinGate; f.showHelpLine.checked = s.showHelpLine;
  };
  getSettings(ctx).then(fill).catch((e) => ctx.reportError(e, '교우 관계 설정 읽기'));
  const save = h('button', { type: 'button', class: 'btn primary', id: 'sv-set-save', onclick: async () => {
    const s = normSettings({ pickMax: f.pickMax.value, lowTotal: f.lowTotal.value, dropBy: f.dropBy.value, lowBelong: f.lowBelong.value, minGapDays: f.minGapDays.value,
      relativeN: f.relativeN.value, mode: f.mode.value, extraSignal: f.extraSignal.value, pinGate: f.pinGate.checked, showHelpLine: f.showHelpLine.checked });
    try { await saveSettings(ctx, s); fill(s); ctx.toast('저장했습니다. 다음 조사부터 반영됩니다(선택 개수). 신호 기준은 바로 반영됩니다.'); } catch (e) { ctx.reportError(e, '교우 관계 설정 저장'); }
  } }, '조사 기준 저장');

  // ----- 휴대폰 알림 -----
  const status = h('p', { class: 'muted small', id: 'sv-push-status' });
  const btn = h('button', { type: 'button', class: 'btn', id: 'sv-push-btn' });
  const draw = () => {
    const st = pushState(ctx);
    const text = { 'off-config': '이 사이트는 푸시 알림 키가 설정되지 않아 켤 수 없습니다.', unsupported: '이 기기·브라우저에서는 알림을 켤 수 없습니다.', 'needs-install': '아이폰은 홈 화면에 앱을 추가한 뒤 그 아이콘으로 열어서 켜야 합니다.',
      denied: `알림이 차단되어 있습니다. ${permissionHelp().steps?.[0] || ''}`, on: '이 기기로 "바로 확인" 신호 알림을 받는 중입니다.', off: '꺼져 있습니다.' }[st];
    status.textContent = text;
    btn.textContent = st === 'on' ? '이 기기 알림 끄기' : '이 기기 알림 켜기';
    btn.disabled = !['on', 'off'].includes(st) && !pushSupported();
  };
  btn.onclick = async () => {
    btn.disabled = true;
    try { if (pushState(ctx) === 'on') await disablePush(ctx); else { await enablePush(ctx); ctx.toast('알림을 켰습니다.'); } } catch (e) { ctx.toast(e.message || '알림을 켜지 못했습니다.', { type: 'warn', ms: 5000 }); }
    btn.disabled = false; draw();
  };
  draw();

  return h('section', { class: 'card', id: 'survey-settings' }, h('h2', {}, '교우 관계 조사'),
    h('p', { class: 'muted small' }, '살펴볼 학생을 고르는 기준입니다. 검증된 임상 기준이 아니라 임시값이므로, 처음 1~2회는 결과를 보면서 맞춰 가세요.'),
    num('pickMax', '친구 선택 개수(문항당)', 2, 5), num('lowTotal', '마음 체크 합계가 이 값 이하면 "관심 필요"', 4, 12), num('dropBy', '지난 조사보다 이만큼 내려가면 ', 1, 12),
    num('lowBelong', '소속감이 이 값 이하이고 선택받지 못하면 "관심 필요"', 1, 3), num('minGapDays', '새 조사 간격 경고(일)', 0, 90),
    h('label', { class: 'block small' }, '기준 방식 ', f.mode), num('relativeN', '상대 기준일 때 표시할 인원', 1, 10),
    h('label', { class: 'block small' }, '교실 분위기 문항(고운 말·함께 어울림·몸이 안전함) ', f.extraSignal),
    h('label', { class: 'block small' }, f.pinGate, ' 살펴볼 학생을 열 때마다 PIN 확인'),
    h('label', { class: 'block small' }, f.showHelpLine, ' 학생 완료 화면에 도움 안내(선생님, 청소년 상담전화 1388) 보이기'),
    save,
    h('h3', {}, '긴급 신호 휴대폰 알림'),
    h('p', { class: 'muted small' }, '"바로 확인" 신호가 제출되면 알림 문구 "확인할 응답이 있습니다"만 갑니다(학생 번호·내용 없음). 이 앱은 실시간 감시 장치가 아니며, 알림이 꺼져 있거나 도착하지 않을 수 있습니다. 긴급한 상황 대응을 앱 알림에 의존하지 마세요.'),
    status, btn);
}
