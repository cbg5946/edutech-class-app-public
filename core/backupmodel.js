// 전체 백업 파일(JSON)·복원 모델. 화면·서버 함수·테스트가 함께 쓰는 계산만 둔다(Firebase 없음). STAGE27.md.
// 파일: { format, v, createdAt, projectId, app, sensitive, counts, cols: { 경로: [[문서ID, 자료], …] }, sum }
//   - sum: cols 전체의 SHA-256. 편집되거나 잘린 파일을 걸러 낸다.
//   - 시각(Timestamp)은 { $ts: [초, 나노초] }로 바꿔 담는다.

export const FORMAT = 'edutech-class-backup';
export const VERSION = 1;

/** 담는 컬렉션과 화면에 보일 이름 */
export const BACKUP_LABELS = {
  settings: '설정', tabs: '탭', events: '일정', sharedEvents: '공개 일정', weekTodos: '이번 주 할 일',
  students: '학생 명단', worksheets: '학습지', answerKeys: '학습지 정답', submissions: '학습지 답안', results: '학습지 채점 결과',
  summaries: '성취 수준 요약', aiSuggestions: 'AI 채점 제안', criteria: '성취기준', diary: '알림장',
  notices: '공지', noticeReads: '공지 읽음', noticeReplies: '공지 회신·서명',
  misconceptions: '오개념 사전', items: '문항 은행', exams: '단원평가', examKeys: '단원평가 정답', examAttempts: '단원평가 응시', examResults: '단원평가 결과',
  parentReports: '보호자 안내문', termReports: '학기 안내서(초안)', termReportsPub: '학기 안내서(공개본)',
  budgetItems: '예산 항목', budgetUses: '예산 사용 내역', budgetMeta: '예산 파일 정보',
  kits: '키트 자료', features: '링크 등 기능 자료', privacy: '개인정보 처리방침 정보',
};
/** 학생의 민감한 기록: 파일에 넣을지 따로 묻는다(출결 까닭·메모, 관찰 기록, 친구 선택·마음 체크) */
export const SENSITIVE_LABELS = {
  attendance: '출결 기록', attendanceDays: '출결 확정 표시', notes: '관찰 누가기록',
  surveyRounds: '교우 조사 회차', surveyPeers: '교우 조사 친구 선택', surveyCare: '교우 조사 마음 체크', surveyFlags: '교우 조사 신호', surveyFollow: '교우 조사 확인 기록',
};
/** 파일에 넣지 않고 복원하지도 않는 것과 그 까닭(화면에 그대로 보여 준다) */
export const NEVER_BACKED_UP = {
  studentSecrets: '학생 비밀번호(복원 뒤 명단에서 다시 발급)',
  parentCodes: '학부모 코드(복원 뒤 다시 발급)', parentAccess: '학부모 코드(복원 뒤 다시 발급)', parentSecrets: '학부모 코드(복원 뒤 다시 발급)',
  consents: '보호자 동의 기록(동의는 보호자가 직접 다시 해야 합니다)',
  gate: '학생·학부모 접속 열기·닫기 설정(복원이 접속을 열지 않게 그대로 둡니다)',
  lockPrefs: '화면 잠금 PIN', pacingCodes: '진도표 교사용 코드(비밀)', userPrefs: '즐겨찾기 키트',
  pushTokens: '푸시 알림 기기', pushDevices: '푸시 알림 기기', teacherPushTokens: '교사 푸시 알림 기기',
  studentSeen: '새 소식 읽음 표시', parentSeen: '새 소식 읽음 표시',
  wcSessions: '진행 중인 워드클라우드 방', qzSessions: '진행 중인 퀴즈 대결 방', pollSessions: '진행 중인 빠른 투표',
  mealCache: '급식 저장본(다시 불러옵니다)', aiUsage: 'AI 사용량 집계',
};
export const BACKUP_TOP = Object.keys(BACKUP_LABELS);
export const SENSITIVE_TOP = Object.keys(SENSITIVE_LABELS);
export const NEVER_TOP = Object.keys(NEVER_BACKED_UP);
export const NESTED_TOP = ['kits', 'features'];   // 아래에 하위 컬렉션이 있는 것

const ID_RE = /^[^/\\]{1,200}$/;
const okId = (s) => typeof s === 'string' && ID_RE.test(s) && s !== '.' && s !== '..' && !/^__.*__$/.test(s);

/** 컬렉션 경로가 담기·복원 대상인지(최상위 이름이 목록에 있고, 컬렉션 경로(홀수 칸)이고, 중첩은 키트·기능만) */
export function pathAllowed(path, { sensitive = true } = {}) {
  if (typeof path !== 'string') return false;
  const seg = path.split('/');
  if (!seg.every(okId) || seg.length % 2 !== 1) return false;
  const top = seg[0];
  const known = BACKUP_TOP.includes(top) || (sensitive && SENSITIVE_TOP.includes(top));
  if (!known) return false;
  return seg.length === 1 || (NESTED_TOP.includes(top) && seg.length <= 7);
}
export const isSensitivePath = (path) => SENSITIVE_TOP.includes(String(path).split('/')[0]);
export const labelOf = (path) => {
  const top = String(path).split('/')[0];
  const base = BACKUP_LABELS[top] || SENSITIVE_LABELS[top] || top;
  return path.includes('/') ? `${base} (${path.split('/').slice(1).join('/')})` : base;
};

// ---------- 값 바꾸기 ----------
const isTs = (v) => v && typeof v === 'object' && typeof v.toMillis === 'function' && 'seconds' in v && 'nanoseconds' in v;
const isPlain = (v) => v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/** Firestore 값 → JSON에 담을 값. 시각은 { $ts }로. 담을 수 없는 값(참조·좌표·바이트·NaN)은 오류로 알린다 */
export function encodeValue(v, where = '') {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`${where}: 숫자가 아닌 값은 백업할 수 없습니다.`);
    return v;
  }
  if (Array.isArray(v)) return v.map((x, i) => encodeValue(x, `${where}[${i}]`));
  if (isTs(v)) return { $ts: [v.seconds, v.nanoseconds] };
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encodeValue(x, `${where}.${k}`)]));
  throw new Error(`${where}: 백업할 수 없는 형식의 값입니다.`);
}
/** JSON 값 → Firestore 값. makeTs(초, 나노초)는 Timestamp를 만드는 함수 */
export function decodeValue(v, makeTs) {
  if (Array.isArray(v)) return v.map((x) => decodeValue(x, makeTs));
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '$ts') {
      const t = v.$ts;
      if (!Array.isArray(t) || t.length !== 2 || !t.every(Number.isInteger)) throw new Error('시각 값이 잘못되었습니다.');
      return makeTs(t[0], t[1]);
    }
    return Object.fromEntries(keys.map((k) => [k, decodeValue(v[k], makeTs)]));
  }
  return v;
}
/** 키 순서와 상관없이 같은 내용이면 같은 글이 되게 */
export function stableStr(v) {
  if (Array.isArray(v)) return `[${v.map(stableStr).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableStr(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

// ---------- 파일 ----------
export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** cols = { 경로: [[id, 자료], …] } (자료는 encodeValue를 거친 것). 비어 있는 경로는 뺀다 */
export async function buildBackup({ projectId, app = {}, sensitive = false, cols, now = new Date() }) {
  const kept = Object.fromEntries(Object.entries(cols).filter(([, docs]) => docs.length));
  const counts = Object.fromEntries(Object.entries(kept).map(([p, d]) => [p, d.length]));
  return { format: FORMAT, v: VERSION, createdAt: now.toISOString(), projectId, app, sensitive: !!sensitive, counts, cols: kept, sum: await sha256Hex(JSON.stringify(kept)) };
}

/** 글 → { ok, file } 또는 { ok:false, error }. 깨진 파일·다른 프로그램의 파일·편집된 파일·허용하지 않는 경로를 거절한다 */
export async function parseBackup(text) {
  let f;
  try { f = JSON.parse(text); } catch {
    return { ok: false, error: /^\s*[{[]/.test(text) ? '백업 파일이 깨졌습니다(끝이 잘렸거나 글자가 망가져 읽을 수 없음).' : '이 앱의 전체 백업 파일(JSON)이 아닙니다. 엑셀용 CSV로는 복원할 수 없습니다.' };
  }
  if (!f || typeof f !== 'object' || f.format !== FORMAT) return { ok: false, error: '이 앱의 전체 백업 파일(JSON)이 아닙니다. 엑셀용 CSV로는 복원할 수 없습니다.' };
  if (!Number.isInteger(f.v) || f.v > VERSION) return { ok: false, error: '더 새로운 버전의 백업 파일입니다. 앱을 새로 고친 뒤 다시 해 보세요.' };
  if (!f.cols || typeof f.cols !== 'object' || Array.isArray(f.cols) || typeof f.sum !== 'string' || typeof f.projectId !== 'string') return { ok: false, error: '백업 파일의 구조가 잘못되었습니다.' };
  if ((await sha256Hex(JSON.stringify(f.cols))) !== f.sum) return { ok: false, error: '백업 파일이 중간에 잘렸거나 고쳐져서 믿을 수 없습니다(검사값이 맞지 않음).' };
  for (const [path, docs] of Object.entries(f.cols)) {
    if (!pathAllowed(path, { sensitive: !!f.sensitive })) return { ok: false, error: `복원할 수 없는 항목이 들어 있습니다: ${path}` };
    if (!Array.isArray(docs)) return { ok: false, error: `${path} 항목의 구조가 잘못되었습니다.` };
    for (const d of docs) {
      if (!Array.isArray(d) || d.length !== 2 || !okId(d[0]) || !d[1] || typeof d[1] !== 'object' || Array.isArray(d[1])) return { ok: false, error: `${path} 항목에 잘못된 문서가 있습니다.` };
    }
  }
  return { ok: true, file: f };
}

/** 화면 요약: [{ path, label, count, sensitive }] 순서는 담는 목록 순 */
export function summarize(file) {
  const order = (p) => { const t = p.split('/')[0]; const i = [...BACKUP_TOP, ...SENSITIVE_TOP].indexOf(t); return i < 0 ? 99 : i; };
  return Object.entries(file.cols).sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
    .map(([path, docs]) => ({ path, label: labelOf(path), count: docs.length, sensitive: isSensitivePath(path) }));
}

/** 서버로 한 번에 보낼 묶음으로 나눈다(개수·글자 수 상한). [{ path, docs }] */
export function chunkFile(file, { maxCount = 250, maxChars = 1_800_000 } = {}) {
  const out = [];
  for (const [path, docs] of Object.entries(file.cols)) {
    let cur = []; let size = 0;
    for (const d of docs) {
      const n = JSON.stringify(d).length;
      if (cur.length && (cur.length >= maxCount || size + n > maxChars)) { out.push({ path, docs: cur }); cur = []; size = 0; }
      cur.push(d); size += n;
    }
    if (cur.length) out.push({ path, docs: cur });
  }
  return out;
}

/** 미리보기 합계: 묶음별 서버 답 [{ path, new, same, differ }] → 경로별 합계 */
export function sumPreview(parts) {
  const by = new Map();
  for (const p of parts) {
    const t = by.get(p.path) || { path: p.path, new: 0, same: 0, differ: 0 };
    t.new += p.new; t.same += p.same; t.differ += p.differ;
    by.set(p.path, t);
  }
  return [...by.values()];
}

/** 복원 방식에 따라 쓰는 문서 수: fill = 새것만, overwrite = 새것 + 달라진 것 */
export const willWrite = (rows, mode) => rows.reduce((n, r) => n + r.new + (mode === 'overwrite' ? r.differ : 0), 0);

/** 지금 학급 정보와 파일의 학급 정보가 다르면 알릴 글(거절은 아니고 경고) */
export function appWarning(fileApp = {}, nowApp = {}) {
  const a = (x) => [x.className, x.grade, x.classNo, x.year].filter((v) => v != null && v !== '').join(' ');
  if (!a(fileApp) || !a(nowApp) || a(fileApp) === a(nowApp)) return '';
  return `파일의 학급(${a(fileApp)})이 지금 앱의 학급(${a(nowApp)})과 다릅니다. 맞는 파일인지 확인하세요.`;
}
