// 사진첩 Drive 읽기·쓰기. 사진은 교사 Drive "에듀테크 앱 사진첩" 폴더에 비공개로만 둔다(링크 공유 안 함).
// 원본(압축본) 1개 + 작은 미리보기 1개를 올린다. 미리보기에 날짜·달·원본 id를 appProperties로 달아 월별로 찾는다.
import { call, ensureFolder, getToken, trash, API, UPLOAD } from '../../core/drive.js';
import { FULL_MAX, FULL_QUALITY, THUMB_MAX, THUMB_QUALITY, fitSize, dateKey, monthOf, photoName, listQuery } from './model.js';

export const PHOTO_FOLDER = '에듀테크 앱 사진첩';

async function toJpeg(file, max, quality) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { w, h } = fitSize(bmp.width, bmp.height, max);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
  if (!blob) throw new Error('사진을 줄이지 못했습니다. 다른 사진으로 해 보세요.');
  return blob;
}

async function put(ctx, blob, meta) {
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', blob, meta.name);
  return call(ctx, `${UPLOAD}?uploadType=multipart&fields=id,name`, { method: 'POST', body: form });
}

/** 사진 1장 올리기: 압축 → 원본 → 미리보기. 반환 { id, date } */
export async function uploadPhoto(ctx, file, when = Date.now(), seq = 0) {
  const [full, thumb] = [await toJpeg(file, FULL_MAX, FULL_QUALITY), await toJpeg(file, THUMB_MAX, THUMB_QUALITY)];
  const parent = await ensureFolder(ctx, PHOTO_FOLDER);
  const date = dateKey(when);
  const name = photoName(when, seq);
  const props = { date, month: monthOf(date) };
  const f = await put(ctx, full, { name, parents: [parent], mimeType: 'image/jpeg', appProperties: { ...props, kind: 'full' } });
  try {
    await put(ctx, thumb, { name: `t_${name}`, parents: [parent], mimeType: 'image/jpeg', appProperties: { ...props, kind: 'thumb', full: f.id } });
  } catch (e) { await trash(ctx, f.id).catch(() => {}); throw e; }
  return { id: f.id, date };
}

/** 한 달 사진 목록 → [{ id(미리보기), fullId, date, name }] */
export async function listMonth(ctx, month) {
  const parent = await ensureFolder(ctx, PHOTO_FOLDER);
  const q = encodeURIComponent(listQuery(parent, month));
  const out = [];
  let page = '';
  do {
    const r = await call(ctx, `${API}/files?q=${q}&pageSize=200&fields=nextPageToken,files(id,name,appProperties)&spaces=drive${page}`);
    for (const f of r.files || []) out.push({ id: f.id, fullId: f.appProperties?.full, date: f.appProperties?.date, name: f.name.replace(/^t_/, '') });
    page = r.nextPageToken ? `&pageToken=${encodeURIComponent(r.nextPageToken)}` : '';
  } while (page);
  return out;
}

/** 파일 내용을 화면에 쓸 수 있는 주소로. 쓰고 나면 URL.revokeObjectURL */
export async function blobUrl(ctx, id) {
  const t = await getToken(ctx);
  const res = await fetch(`${API}/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${t}` } });
  if (!res.ok) throw Object.assign(new Error(`사진을 불러오지 못했습니다 (HTTP ${res.status})`), { status: res.status });
  return URL.createObjectURL(await res.blob());
}

/** 사진 지우기(Drive 휴지통, 30일 뒤 영구 삭제) */
export async function removePhoto(ctx, p) {
  if (p.fullId) await trash(ctx, p.fullId);
  await trash(ctx, p.id);
}
