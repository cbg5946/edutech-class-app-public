// 출판사 진도표 내려주기: GET /api/pacing?f=index 또는 f=<파일 이름>[&c=<교사용 코드>]
// 진도표(data/pacing/*.json)는 공개 폴더에 두지 않고 이 함수로만 준다(STAGE31).
// 받을 수 있는 사람: ① 이 사이트 운영자 교사(로그인 토큰) ② 운영자가 나눠 준 교사용 코드(설정 화면 "진도표 나눠 주기"에서 만든 코드, 또는 환경변수 PACING_CODES 쉼표로 여러 개)를 가진 다른 교사 앱.
// 다른 교사의 앱이 다른 주소에서 부르므로 CORS를 연다. 코드는 주소의 c로 받아 사전 요청(preflight)을 피한다.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyRequest, adminApp, json, errorResponse, httpError } from './_lib/verify.js';

const NAME_RE = /^[a-z0-9-]{1,30}$/;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization' };

export const codeOk = (given, list) => {
  const a = Buffer.from(String(given || ''));
  if (!a.length) return false;
  return String(list || '').split(',').map((s) => s.trim()).filter(Boolean).some((c) => {
    const b = Buffer.from(c);
    return a.length === b.length && timingSafeEqual(a, b);
  });
};

/** 운영자가 설정 화면에서 만든 코드(pacingCodes/main.codes). 못 읽으면 없는 것으로 */
async function storedCodes() {
  try {
    const s = await getFirestore(adminApp()).doc('pacingCodes/main').get();
    const c = s.exists ? s.data().codes : [];
    return Array.isArray(c) ? c.filter((x) => typeof x === 'string').join(',') : '';
  } catch { return ''; }
}

async function readData(name) {
  const dirs = [join(process.cwd(), 'data', 'pacing'), join(process.env.LAMBDA_TASK_ROOT || '', 'data', 'pacing'), new URL('../../data/pacing/', import.meta.url).pathname];
  for (const d of dirs) {
    try { return await readFile(join(d, `${name}.json`), 'utf8'); } catch { /* 다음 위치 */ }
  }
  return null;
}

const withCors = (res) => { for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v); return res; };

export default async (req) => {
  if (req.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));
  if (req.method !== 'GET') return withCors(json(405, { error: 'GET만 허용됩니다.' }));
  try {
    const url = new URL(req.url);
    const name = url.searchParams.get('f') || '';
    if (!NAME_RE.test(name)) throw httpError(400, '요청 형식이 올바르지 않습니다.');
    if (req.headers.get('authorization')) await verifyRequest(req, { role: 'teacher' });
    else {
      const given = url.searchParams.get('c') || '';
      if (!given) throw httpError(401, '교사용 코드가 필요합니다.', 'need-code');
      if (!codeOk(given, process.env.PACING_CODES) && !codeOk(given, await storedCodes())) throw httpError(403, '교사용 코드가 맞지 않습니다.', 'bad-code');
    }
    const text = await readData(name);
    if (text == null) throw httpError(404, '진도표 파일이 없습니다.', 'no-file');
    return withCors(new Response(text, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=86400' } }));
  } catch (e) {
    return withCors(errorResponse(e));
  }
};

export const config = { path: '/api/pacing' };
