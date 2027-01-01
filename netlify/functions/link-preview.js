// 링크 미리보기: 주소의 제목과 대표 이미지(og:image)를 찾아 돌려준다. 교사만, 링크를 추가할 때 1번.
// 결과는 화면이 Firestore에 저장하므로 같은 링크로 다시 부르지 않는다(Netlify 크레딧 절약).
// 보안: http/https만, 사설·내부 주소 거부(되돌려 보내기마다 다시 검사), 5초 제한, HTML 512KB까지만 읽는다.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { isPrivateIp, parseMeta } from './_lib/meta.js';

const MAX_BYTES = 512 * 1024;
const MAX_HOPS = 3;

async function assertPublic(u) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw httpError(400, 'http/https 주소만 됩니다.');
  if (u.username || u.password) throw httpError(400, '주소 형식이 올바르지 않습니다.');
  // 로컬 화면 테스트 서버에서만 켜는 값(실제 배포에는 넣지 않는다)
  if (process.env.LINK_PREVIEW_ALLOW_PRIVATE === '1') return;
  if (u.port && !['80', '443'].includes(u.port)) throw httpError(400, '이 주소는 미리보기를 가져올 수 없습니다.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((x) => x.address);
  if (!ips.length || ips.some(isPrivateIp)) throw httpError(400, '이 주소는 미리보기를 가져올 수 없습니다.');
}

async function readLimited(res) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    const { url } = await req.json().catch(() => ({}));
    let u;
    try { u = new URL(String(url || '')); } catch { throw httpError(400, '주소 형식이 올바르지 않습니다.'); }

    const signal = AbortSignal.timeout(5000);
    let res;
    for (let hop = 0; ; hop++) {
      await assertPublic(u);
      res = await fetch(u, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; ClassLinkPreview/1.0)', accept: 'text/html' } });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        if (hop >= MAX_HOPS) throw httpError(400, '되돌려 보내기가 너무 많습니다.');
        res.body?.cancel().catch(() => {});
        u = new URL(loc, u);
        continue;
      }
      break;
    }
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) {
      res.body?.cancel().catch(() => {});
      return json(200, { title: '', image: '' });
    }
    return json(200, parseMeta(await readLimited(res), u.href));
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return json(200, { title: '', image: '' });
    if (!e.status && e instanceof TypeError) return json(200, { title: '', image: '' });   // 연결 실패
    return errorResponse(e);
  }
};

export const config = { path: '/api/link-preview' };
