// 학부모 코드 공통: 코드 만들기·정규화·해시, 만료일 계산 (5단계, STAGE5.md 4~5절).
import { createHash, randomInt } from 'node:crypto';

/** 0/O, 1/I를 뺀 32글자. 10자리 → 약 50비트. */
export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 10;
export const SID_RE = /^s[0-9]{2}$/;

export const newCode = () => Array.from({ length: CODE_LEN }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
/** 입력: 소문자·공백·'-' 허용. 형식이 틀리면 null. */
export function normalizeCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[\s-]/g, '');
  return c.length === CODE_LEN && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}
export const hashCode = (code) => createHash('sha256').update(code).digest('hex');
export const prettyCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;

const KST = 9 * 3600e3;
/** 설정의 만료일('YYYY-MM-DD')이 있으면 그날 23:59:59(KST). 없으면 다음 2월 말. */
export function expiryFor(setting, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(setting || '');
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59) - KST;
    if (Number.isFinite(t) && t > now.getTime()) return new Date(t);
  }
  const k = new Date(now.getTime() + KST);
  let y = k.getUTCFullYear();
  const endFeb = (yy) => Date.UTC(yy, 2, 0, 23, 59, 59) - KST;   // 3월 0일 = 2월 마지막 날
  if (endFeb(y) <= now.getTime()) y += 1;
  return new Date(endFeb(y));
}

// ----- 보호자 2명(STAGE10.md) -----
// 보호자 1은 예전과 같은 문서(parentAccess/{sid})를 쓰고, 보호자 2는 parentAccess/{sid}_2를 쓴다.
export const GUARDIANS = [1, 2];
export const RELS = ['어머니', '아버지', '보호자'];
export const guardianOf = (g) => (Number(g) === 2 ? 2 : 1);
export const accessId = (sid, g = 1) => (guardianOf(g) === 2 ? `${sid}_2` : sid);
export const cleanRel = (r) => (RELS.includes(r) ? r : '');
/** 'g' 없이 온 요청: 발급은 보호자 1만, 재발급·폐기는 이미 있는 보호자 모두 */
export function slotsFor(action, g, existing2) {
  if (g != null) return [guardianOf(g)];
  if (action === 'issue') return [1];
  return existing2 ? [1, 2] : [1];
}
