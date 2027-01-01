// 살펴볼 학생 #/survey/{rid}/care (교사): 열 때마다 PIN 확인. 신호 목록·이유·글·변화·확인 기록. STAGE12.md 6-4절.
// 신호는 진단이 아니다. 판정 단어를 쓰지 않고 이유를 쉬운 말로 보여 준다.
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { openGate, watchIdle, needPinCard } from './gate.js';
import { track } from '../../core/errors.js';
import { loadModel, flagsAt } from './load.js';
import { studentTrend, hasMsg, sidNum, cellText, EXTRA_LABEL, LEVEL_RANK, MEMO_MAX } from './model.js';
import { selfTotal, REASON_TEXT, LEVEL_TEXT } from './signals.js';
import { saveFollow, ackStudent } from './data.js';

export const FOLLOW = [['new', '새 신호'], ['checked', '확인함'], ['talked', '면담함'], ['watching', '지켜보는 중'], ['done', '해결']];

export async function surveyCarePage(el, { rid }, ctx) {
  setTitle('살펴볼 학생');
  const box = h('div', { id: 'survey-care' });
  el.append(box);
  let m;
  try { m = await loadModel(ctx); } catch (e) { return ctx.reportError(e, '조사 결과 읽기'); }
  const index = m.rounds.findIndex((r) => r.id === rid);
  if (index < 0) { box.append(h('p', { class: 'muted' }, '조사를 찾을 수 없습니다.'), h('a', { class: 'btn', href: '#/survey' }, '목록으로')); return; }

  // 열 때마다 PIN 확인(설정에서 끌 수 있음)
  // 분석 화면에서 이미 PIN을 확인했으면(5분 안) 다시 묻지 않는다
  const gate = await openGate(ctx, m.settings, '살펴볼 학생을 열려면 PIN을 입력하세요');
  if (gate === 'nopin') { box.append(needPinCard()); return; }
  if (gate !== 'ok') { go('#/home'); return; }
  track('살펴볼 학생 열기');

  let openSid = null;
  const r = m.rounds[index];
  const flags = flagsAt(m, index);
  const name = (sid) => { const s = m.roster.get(sid); const n = s ? `${s.number}번` : sid; return n; };

  // 자리를 비우면 이 화면을 닫는다
  const offIdle = watchIdle(() => { ctx.toast('오래 쓰지 않아 닫았습니다.'); go('#/home'); });

  function drawAll() {
    const rows = r.sids.map((sid) => ({ sid, ...flags.get(sid) })).filter((x) => x.level).sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || sidNum(a.sid) - sidNum(b.sid));
    const msgs = r.sids.filter((sid) => hasMsg(r.care.get(sid)));
    box.replaceChildren(
      h('section', { class: 'card' },
        h('div', { class: 'section-head' }, h('h2', {}, `살펴볼 학생 · ${r.title}`),
          h('div', { class: 'row' },
            h('button', { type: 'button', class: 'btn small', onclick: () => box.classList.toggle('survey-blur') }, '화면 가리기'),
            h('a', { class: 'btn small', href: `#/survey/${rid}` }, '분석으로'))),
        h('p', { class: 'muted small' }, '표시된 학생은 진단받은 것이 아니라, 직접 살펴보고 이야기해 볼 학생입니다. 기준은 설정에서 조정할 수 있고, 처음 1~2회는 기준을 맞추는 용도로 보세요. 표시되지 않았다고 괜찮다는 뜻은 아닙니다.'),
        r.stats.lowResponse ? h('p', { class: 'warn-text' }, '응답이 적어 친구 관계 신호는 내지 않았습니다.') : null,
        rows.length ? h('div', { class: 'care-list', id: 'care-list' }, rows.map(rowEl)) : h('p', { class: 'muted', id: 'care-empty' }, '이번 조사에서 표시된 학생이 없습니다.')),
      h('section', { class: 'card' }, h('h2', {}, '선생님께 쓴 글'), h('p', { class: 'muted small' }, '사전에 걸리지 않는 표현이 있으므로 글은 모두 직접 읽어 보세요.'),
        msgs.length ? h('div', { class: 'care-msgs', id: 'care-msgs' }, msgs.sort((a, b) => LEVEL_RANK[flags.get(b)?.level] - LEVEL_RANK[flags.get(a)?.level] || sidNum(a) - sidNum(b)).map((sid) =>
          h('div', { class: 'care-msg' }, h('strong', {}, name(sid)), h('blockquote', {}, r.care.get(sid).msg)))) : h('p', { class: 'muted' }, '쓴 글이 없습니다.')));
  }

  function rowEl(x) {
    const f = m.follows.get(x.sid);
    const open = openSid === x.sid;
    const reasons = h('div', { class: 'chips' }, x.reasons.map((rs) => h('span', { class: `chip rs-${rs.level}`, title: REASON_TEXT[rs.code] }, REASON_TEXT[rs.code])));
    // 닫힌 줄: 단계 이름만(번호·이유 숨김). 누르면 그 학생 한 명만 펼친다.
    const head = open
      ? h('button', { type: 'button', class: 'care-head', 'aria-expanded': 'true', onclick: () => { openSid = null; drawAll(); } },
        h('strong', {}, name(x.sid)), h('span', { class: 'badge' }, LEVEL_TEXT[x.level]), h('span', { class: 'muted small' }, FOLLOW.find(([k]) => k === (f?.status || 'new'))?.[1]))
      : h('button', { type: 'button', class: 'care-head care-hidden', 'aria-expanded': 'false', 'aria-label': `${LEVEL_TEXT[x.level]} (눌러서 내용 보기)`, onclick: () => { openSid = x.sid; drawAll(); } },
        h('span', { class: 'badge' }, LEVEL_TEXT[x.level]), h('span', { class: 'muted small' }, '눌러서 보기'));
    const wrap = h('div', { class: `care-row lv-${x.level}`, dataset: { sid: x.sid, level: x.level } }, head, open ? reasons : null);
    if (open) wrap.append(detail(x, f));
    return wrap;
  }

  function detail(x, f) {
    const care = r.care.get(x.sid);
    const trend = studentTrend(m.rounds, [x.sid], m.settings.dropBy).get(x.sid);
    const status = h('select', { id: 'care-status', 'aria-label': '확인 상태' }, FOLLOW.map(([k, t]) => h('option', { value: k, selected: k === (f?.status || 'new') }, t)));
    const note = h('textarea', { id: 'care-note', rows: '2', maxlength: String(MEMO_MAX), 'aria-label': '메모' });
    note.value = f?.note || '';
    return h('div', { class: 'care-detail' },
      x.level === 'red' ? h('div', { class: 'care-guide', id: 'care-guide' }, h('strong', {}, '대응 순서'), h('ol', {},
        h('li', {}, '오늘 안에 학생과 따로 이야기합니다.'),
        h('li', {}, '안전이 걱정되면 상담교사·관리자에게 바로 알리고 학교의 위기 대응 절차를 따릅니다.'),
        h('li', {}, '보호자 연락 여부는 학교 절차를 확인합니다.'),
        h('li', {}, '학교폭력·아동학대가 의심되면 법정 신고·보고 절차를 확인합니다.'),
        h('li', { class: 'muted' }, '이 앱은 절차를 대신하지 않습니다.'))) : null,
      h('p', { class: 'small' }, `소속감 ${r.peers.get(x.sid)?.belong ?? '-'} · 마음 체크 합계 ${selfTotal(care?.self) ?? '-'} · 받은 선택 ${r.stats.recv.get(x.sid)?.n ?? 0}명`),
      h('p', { class: 'small muted' }, '회차별: ', trend.map((c, k) => `${k + 1}회 ${cellText(c)}`).join(' → ')),
      care?.extra ? h('p', { class: 'small' }, '교실 분위기(1~4) ', ['x1', 'x2', 'x3', 'x4'].map((k) => `${EXTRA_LABEL[k]} ${care.extra[k] ?? '-'}`).join(' · ')) : null,
      hasMsg(care) ? h('blockquote', { id: 'care-text' }, care.msg) : null,
      care?.talk ? h('p', { class: 'warn-text' }, '선생님과 따로 이야기하고 싶다고 했어요.') : null,
      h('div', { class: 'row' }, h('label', {}, '상태 ', status)),
      h('label', { class: 'block small' }, `메모 (${MEMO_MAX}자, 진단명·판정 단어는 쓰지 마세요. 상담 기록 본문은 학교 지정 방식을 따르세요)`, note),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary small', id: 'care-save', onclick: async () => {
          try {
            const st = status.value === 'new' ? 'checked' : status.value;
            await saveFollow(ctx, x.sid, { status: st, note: note.value });
            await ackStudent(ctx, x.sid);
            m.follows.set(x.sid, { sid: x.sid, status: st, note: note.value.slice(0, MEMO_MAX) });
            ctx.toast('확인했습니다.');
            drawAll();
          } catch (e) { ctx.reportError(e, '확인 기록 저장'); }
        } }, '확인함으로 저장')));
  }

  drawAll();
  return offIdle;
}
