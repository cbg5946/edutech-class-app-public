// 개인정보 처리방침·동의의 계산 (화면·Firebase 없이 테스트). STAGE26.md
// 설치한 교사가 채우는 값은 privacy/notice 문서에, 보호자 동의는 consents/{sid 또는 sid_2}에 둔다.

/** 처리방침·동의 문구를 고치면 올린다. 올리면 보호자에게 동의 안내가 다시 뜬다 */
export const PRIVACY_VERSION = 2;   // 2: 공지 회신·서명, 사진첩, 출결·관찰·교우 조사 항목을 문구에 더함

export const LIMITS = { school: 40, teacher: 20, officer: 40, contact: 80, retention: 120, region: 40 };
export const DEFAULT_RETENTION = '학년도가 끝나면 백업한 뒤 바로 초기화해 지웁니다';

/** 화면 입력을 저장할 값으로 다듬는다(공백 정리·길이 제한). 처리방침에 쓰는 설치자 정보 */
export function cleanNotice(raw = {}) {
  const t = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    school: t(raw.school, LIMITS.school), teacher: t(raw.teacher, LIMITS.teacher),
    officer: t(raw.officer, LIMITS.officer), contact: t(raw.contact, LIMITS.contact),
    retention: t(raw.retention, LIMITS.retention) || DEFAULT_RETENTION, region: t(raw.region, LIMITS.region),
    aiOn: raw.aiOn !== false, aiPaid: raw.aiPaid === true,
  };
}

/** 처리방침에 꼭 필요한 입력이 비었는지: 비어 있는 항목 이름 목록 */
export function missingNotice(n = {}) {
  const need = [['school', '학교 이름'], ['teacher', '담임 표시 이름'], ['officer', '개인정보 보호책임자(또는 담당 부서)'], ['contact', '문의 연락처']];
  return need.filter(([k]) => !String(n[k] || '').trim()).map(([, label]) => label);
}

/** 보호자 동의 상태: agreed(지금 문구에 동의) | old(옛 문구에 동의, 다시 안내) | withdrawn(철회) | none */
export function consentState(c, version = PRIVACY_VERSION) {
  if (!c) return 'none';
  if (c.agreed === false) return 'withdrawn';
  return Number(c.v) === version ? 'agreed' : 'old';
}

/** 명단 × 동의 기록 → 번호별 상태와 합계. 보호자 2는 {sid}_2, 한 명이라도 동의하면 그 학생은 동의로 본다 */
export function consentSummary(roster, consents, version = PRIVACY_VERSION) {
  const by = new Map();
  for (const c of consents) by.set(c.id, c);
  const rows = roster.filter((s) => s.active).map((s) => {
    const states = [by.get(s.sid), by.get(`${s.sid}_2`)].filter(Boolean).map((c) => consentState(c, version));
    const state = states.includes('agreed') ? 'agreed' : states.includes('withdrawn') ? 'withdrawn' : states.includes('old') ? 'old' : 'none';
    return { sid: s.sid, number: s.number, state };
  });
  const count = (k) => rows.filter((r) => r.state === k).length;
  return { rows, agreed: count('agreed'), old: count('old'), withdrawn: count('withdrawn'), none: count('none') };
}

export const STATE_LABEL = { agreed: '동의', old: '다시 안내 필요', withdrawn: '철회', none: '아직 안 함' };

const or = (v, d) => (String(v || '').trim() ? String(v).trim() : d);

/** 처리방침 본문: [{ title, paras?: [글], rows?: [[칸, 칸…]] }] — 설치자 정보를 끼워 넣는다 */
export function policySections(notice = {}) {
  const n = { ...cleanNotice(notice) };
  const blank = '(선생님이 설정에서 입력해 주세요)';
  const school = or(n.school, blank); const teacher = or(n.teacher, blank);
  const ai = n.aiOn
    ? [`AI 채점 제안을 쓸 때 학생의 서술형 답안 글이나 손글씨 그림이 Google Gemini로 전달됩니다. 학생 번호와 이름은 보내지 않습니다.`,
      n.aiPaid
        ? '이 학급은 유료 Gemini 키를 사용합니다. 유료 서비스에서는 보낸 내용을 Google 제품 개선에 쓰지 않는다고 안내되어 있으나, 담임이 약관을 직접 확인합니다.'
        : '이 학급은 무료 Gemini 키를 사용합니다. 무료 구간에서는 Google이 보낸 내용을 제품 개선에 쓰고 사람이 검토할 수 있다고 안내되어 있습니다. 그래서 답안에 이름·연락처 같은 개인정보를 쓰지 않도록 학생에게 안내합니다.']
    : ['이 학급은 AI 채점을 쓰지 않습니다. 학생 답안은 외부 AI로 보내지 않습니다.'];
  return [
    { title: '1. 처리 목적', paras: [`${school}의 ${teacher} 담임이 수업과 학급 운영을 위해 학습지·단원평가 진행과 채점, 학습 상황 안내, 출결과 학급 소식 전달에 씁니다.`] },
    { title: '2. 처리하는 항목', rows: [
      ['구분', '항목', '비고'],
      ['학생', '번호, 성별, 접속 비밀번호(숫자 6자리)', '실명·별칭은 저장하지 않습니다'],
      ['학생', '학습지 답안(글·손글씨), 단원평가 응시 기록, 채점 결과, 성취 수준', '손글씨에 이름을 쓰면 그대로 저장됩니다'],
      ['학생', '교우 관계 조사와 마음 체크 응답', '조사를 열 때만. 선생님만 봅니다'],
      ['학생', '결석·지각 기록과 사유, 관찰 기록', '선생님만 봅니다'],
      ['학생', '사진첩에 올린 사진', '선생님의 Google Drive에 저장하며 선생님만 봅니다'],
      ['보호자', '접속 코드와 만료일, 알림을 켠 기기 주소, 공지 회신에 적은 내용과 손글씨 서명', '이름·전화번호를 따로 모으지 않습니다. 회신에 적으면 그대로 저장됩니다'],
      ['학생·보호자', '마지막 접속 시각', '로그인 계정에 기록되며 선생님만 봅니다(새 학년 비밀번호 유출 확인용)'],
      ['기기', '글자 크기·화면 모드 같은 설정', '이 기기에만 저장되고 서버로 보내지 않습니다'],
    ] },
    { title: '3. 보유 기간과 파기', paras: [`${n.retention}. 파기는 선생님이 복원용 전체 백업 파일을 받은 뒤 "새 학년 초기화"를 눌러 하며, 받은 백업 파일(학생 기록이 들어 있음)은 선생님만 보관하고 보유 기간이 끝나면 지웁니다. 사진첩의 사진은 "새 학년 초기화"로 지워지지 않으니 선생님이 사진첩에서 직접 지웁니다. 초기화 뒤에는 이 파일로만 되살릴 수 있습니다. 이때 학생 접속 비밀번호와 보호자 코드도 새로 발급해 지난해 접속은 끊깁니다. 동의를 철회하면 담임에게 요청해 그 학생의 자료를 지체 없이 지웁니다.`] },
    { title: '4. 처리를 맡기는 곳 (위탁·국외 이전)', rows: [
      ['업체', '하는 일', '전달되는 정보'],
      ['Google Firebase', '로그인과 자료 저장', '2번의 항목 대부분' + (n.region ? ` (저장 지역: ${n.region})` : '')],
      ['Google Drive', '사진과 학습지 자료 저장', '올린 사진과 파일'],
      ['Netlify', '화면 배포와 서버 기능 실행', '요청을 처리하는 동안의 정보'],
      ...(n.aiOn ? [['Google Gemini', 'AI 채점 제안', '답안 글·손글씨 그림(번호·이름 없음)']] : []),
    ], paras: ai.concat(['위 업체의 서버는 국외에 있을 수 있습니다. 제3자에게 제공하지 않으며, 광고·분석 목적으로 쓰지 않습니다.']) },
    { title: '5. 정보주체와 법정대리인의 권리', paras: ['열람·정정·삭제·처리 정지와 동의 철회를 요청할 수 있습니다. 만 14세 미만 학생은 법정대리인(보호자)이 행사합니다. 아래 연락처로 요청하면 지체 없이 처리합니다. 동의하지 않아도 수업에서 불이익은 없으며, 종이 등 다른 방법으로 참여합니다. 다만 앱 기능은 제한될 수 있습니다.'] },
    { title: '6. 개인정보 보호책임자와 문의', paras: [`${or(n.officer, blank)} · ${or(n.contact, blank)}`] },
    { title: '7. 자동으로 수집하는 정보', paras: ['접속 확인을 위한 로그인 정보가 이 기기의 브라우저에 저장됩니다. 광고·행태 분석용 쿠키는 쓰지 않습니다. 브라우저 설정에서 저장된 정보를 지우면 다시 로그인해야 합니다.'] },
    { title: '8. 방침의 변경', paras: [`이 방침은 변경되면 이 화면에 먼저 알리고, 내용이 크게 달라지면 보호자께 동의를 다시 안내합니다. (문구 버전 ${PRIVACY_VERSION})`] },
  ];
}

/** 학부모 동의 문구(체크 전에 보여 줄 요약) */
export function consentLines(notice = {}) {
  const n = cleanNotice(notice);
  const school = or(n.school, '학교'); const teacher = or(n.teacher, '담임');
  return [
    `${school} ${teacher} 담임이 학급 웹앱에서 자녀의 정보를 아래처럼 처리합니다.`,
    '목적: 학습지·단원평가 진행과 채점, 학습 상황 안내, 출결·학급 소식 전달',
    '항목: 자녀 번호·성별, 학습지·단원평가 답안과 결과, 출결과 사유, 관찰 기록, 교우 관계 조사와 마음 체크 응답, 사진, 보호자 접속 코드, 공지 회신과 서명',
    `보유 기간: ${n.retention}. 동의를 철회하면 지체 없이 지웁니다.`,
    `맡기는 곳: Google(Firebase, 저장·로그인·Drive 사진과 자료), Netlify(운영)${n.aiOn ? `, Google Gemini(AI 채점 보조, 번호·이름은 보내지 않음${n.aiPaid ? '' : '. 무료 서비스라 답안이 Google 제품 개선에 쓰이고 사람이 검토할 수 있습니다'})` : ''}. 국외 서버일 수 있습니다.`,
    '동의하지 않아도 수업에서 불이익은 없습니다. 이 동의는 학교에서 받는 서면 동의를 대신하지 않습니다.',
  ];
}

/** 마지막 접속을 "방금·3시간 전·5일 전·없음"으로 */
export function agoText(t, now = Date.now()) {
  if (!t) return '없음';
  const m = Math.max(0, Math.floor((now - t) / 60000));
  if (m < 2) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

/** 번호별 마지막 접속 칸 글 */
export const lastSeenText = (info, now = Date.now()) => (info ? `학생 ${agoText(info.student, now)} · 보호자 ${agoText(info.parent, now)}` : '');

/** 새 비밀번호·코드를 나눠 주기 전에 이미 접속한 번호: 발급 시각(since) 뒤에 접속한 번호 목록 */
export function accessedSince(times, since) {
  return Object.entries(times || {}).filter(([, v]) => (v.student || 0) > since || (v.parent || 0) > since).map(([sid]) => sid).sort();
}
