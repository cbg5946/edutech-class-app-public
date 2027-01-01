// 전체 백업 읽기 (교사만). STAGE27.md.
// 브라우저가 { op:'plan' } 으로 경로 목록을 받고, { op:'page', path, after } 로 한 쪽씩 받아 JSON 파일을 만든다(함수 응답 한도 때문에 쪽으로 나눔).
// 비밀번호·학부모 코드·동의 기록 등은 목록에 없어 읽지 않는다(core/backupmodel.js NEVER_BACKED_UP).
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { listPaths, readPage, serverProjectId } from './_lib/backup.js';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const db = getFirestore(adminApp());
    if (body?.op === 'plan') return json(200, { projectId: serverProjectId(), paths: await listPaths(db, { sensitive: body.sensitive === true }) });
    if (body?.op === 'page') {
      if (typeof body.path !== 'string') throw httpError(400, '경로가 필요합니다.');
      return json(200, await readPage(db, body.path, { after: typeof body.after === 'string' ? body.after : '' }));
    }
    throw httpError(400, '알 수 없는 요청입니다.');
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/backup' };
