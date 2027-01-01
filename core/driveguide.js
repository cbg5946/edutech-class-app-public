// 지도서에서 뽑은 글을 교사 본인의 Google Drive에 보관하고 다시 불러오기 (퀴즈 대결의 "지도서로 문제 만들기"). 설계: STAGE19.md
// 저장하는 것은 쪽별 글(JSON)뿐이고 지도서 원본 파일이 아니다. 앱 서버(Firestore)에는 아무것도 저장하지 않는다.
// 권한은 drive.file(이 앱이 만든 파일만)이고 파일은 공유하지 않는다(교사 본인만 보임). 로그인·권한 창은 학습지 자료 올리기(core/drive.js)와 같은 것을 쓴다.
import { call, ensureFolder, API, UPLOAD } from './drive.js';

export const GUIDE_FOLDER = '에듀테크 앱 지도서 글';
export const GUIDE_MAX_PAGES = 400;
export const GUIDE_MAX_PAGE_CHARS = 20000;
const SUFFIX = '.지도서글.json';

export const guideFileName = (name) => `${String(name || '지도서').replace(/\.(hwpx?|pdf)$/i, '').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || '지도서'}${SUFFIX}`;
export const guideTitle = (fileName) => String(fileName || '').replace(SUFFIX, '');

/** 불러온 글 검사: { v:1, name, pages:[글] }. 틀리면 null */
export function checkGuide(data) {
  if (!data || data.v !== 1 || !Array.isArray(data.pages) || !data.pages.length || data.pages.length > GUIDE_MAX_PAGES) return null;
  if (data.pages.some((p) => typeof p !== 'string' || p.length > GUIDE_MAX_PAGE_CHARS)) return null;
  return { name: String(data.name || '').slice(0, 100), pages: data.pages };
}

const inFolder = async (ctx) => {
  const parent = await ensureFolder(ctx, GUIDE_FOLDER);
  return { parent, q: encodeURIComponent(`'${parent}' in parents and trashed=false`) };
};

/** [{ id, name, modifiedTime }] 최근 순 */
export async function listGuides(ctx) {
  const { q } = await inFolder(ctx);
  const out = await call(ctx, `${API}/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=100&spaces=drive`);
  return (out.files || []).filter((f) => f.name.endsWith(SUFFIX)).map((f) => ({ id: f.id, name: guideTitle(f.name), fileName: f.name, modifiedTime: f.modifiedTime }));
}

/** 쪽별 글(문자열 배열)을 올린다. 같은 이름이 있으면 새 것으로 바꾼다(옛것은 휴지통). 돌려줌 { id } */
export async function saveGuide(ctx, name, pages) {
  const fileName = guideFileName(name);
  const { parent } = await inFolder(ctx);
  const old = (await listGuides(ctx)).filter((g) => g.fileName === fileName);
  const body = JSON.stringify({ v: 1, name: guideTitle(fileName), pages });
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name: fileName, parents: [parent], mimeType: 'application/json' })], { type: 'application/json' }));
  form.append('file', new Blob([body], { type: 'application/json' }), fileName);
  const file = await call(ctx, `${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', body: form });
  for (const g of old) await trashGuide(ctx, g.id).catch(() => {});
  return { id: file.id };
}

export async function loadGuide(ctx, id) {
  const data = await call(ctx, `${API}/files/${encodeURIComponent(id)}?alt=media`);
  const g = checkGuide(data);
  if (!g) throw Object.assign(new Error('이 파일은 지도서 글 형식이 아닙니다.'), { code: 'drive/guide-format' });
  return g;
}

/** Drive 휴지통으로 (30일 뒤 영구 삭제) */
export const trashGuide = (ctx, id) => call(ctx, `${API}/files/${encodeURIComponent(id)}?fields=id`, {
  method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }),
});
