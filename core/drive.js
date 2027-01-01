// 교사 Google Drive에 학습지 자료 올리기 (권한: drive.file = 이 앱이 만든 파일만).
// 교사 브라우저 → Google Drive로 바로 올린다. 서버 함수·Netlify 크레딧을 쓰지 않는다.
// 토큰은 Google Identity Services(토큰 방식)로 받고 이 창 메모리에만 둔다(약 1시간, 만료되면 다시 받음).

const GIS_URL = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const API = 'https://www.googleapis.com/drive/v3';
export const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const FOLDER_NAME = '에듀테크 앱 학습지';

let token = null;        // { value, until }
let gisLoaded = null;
const folderIds = new Map();   // 폴더 이름 → id

export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisLoaded ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = GIS_URL;
    s.onload = ok;
    s.onerror = () => { gisLoaded = null; fail(Object.assign(new Error('Google 로그인 도구를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'), { code: 'drive/gis-load' })); };
    document.head.append(s);
  });
  return gisLoaded;
}

/** Drive 권한 토큰. 처음 한 번은 Google 권한 창이 뜬다(버튼을 누른 직후에 불러야 팝업이 막히지 않음). */
export async function getToken(ctx) {
  if (token && Date.now() < token.until) return token.value;
  const clientId = ctx.cfg?.googleClientId;
  if (!clientId) throw Object.assign(new Error('Drive 연결 설정이 없습니다. Netlify 환경변수 GOOGLE_OAUTH_CLIENT_ID를 넣고 다시 배포하세요(INSTALL.md 9절).'), { code: 'drive/no-client' });
  await loadGis();
  return new Promise((ok, fail) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      login_hint: ctx.user?.email || undefined,
      callback: (r) => {
        if (r.error) return fail(Object.assign(new Error(`Google Drive 권한을 받지 못했습니다 (${r.error}).`), { code: `drive/${r.error}` }));
        token = { value: r.access_token, until: Date.now() + (Number(r.expires_in) - 60) * 1000 };
        ok(token.value);
      },
      error_callback: (e) => fail(Object.assign(new Error(e?.type === 'popup_closed' ? 'Google 권한 창이 닫혔습니다. 다시 눌러 주세요.' : 'Google 권한 창을 열지 못했습니다. 팝업 차단을 풀어 주세요.'), { code: `drive/${e?.type || 'popup'}` })),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export async function call(ctx, url, opts = {}) {
  const t = await getToken(ctx);
  const res = await fetch(url, { ...opts, headers: { authorization: `Bearer ${t}`, ...(opts.headers || {}) } });
  if (res.status === 401) token = null;
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch { /* 빈 응답 */ }
    throw Object.assign(new Error(`Google Drive 오류 (HTTP ${res.status}) ${msg}`.trim()), { code: `drive/http-${res.status}`, status: res.status });
  }
  return res.status === 204 ? null : res.json();
}

/** 이 앱이 만든 폴더(기본 '에듀테크 앱 학습지'). 이 앱이 만든 것만 보인다. 없으면 만든다. */
export async function ensureFolder(ctx, name = FOLDER_NAME) {
  if (folderIds.has(name)) return folderIds.get(name);
  const q = encodeURIComponent(`name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = await call(ctx, `${API}/files?q=${q}&fields=files(id)&spaces=drive`);
  if (found.files?.length) { folderIds.set(name, found.files[0].id); return found.files[0].id; }
  const made = await call(ctx, `${API}/files?fields=id`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }),
  });
  folderIds.set(name, made.id);
  return made.id;
}

/**
 * 파일 올리기 → "링크가 있는 모든 사용자: 보기" 공유 → { driveId, name }
 * 공유가 막히면(학교 Workspace 등) code 'drive/share-blocked' 오류. 올린 파일은 휴지통으로 보낸다.
 */
export async function uploadPublic(ctx, blob, name) {
  const parent = await ensureFolder(ctx);
  const meta = { name, parents: [parent], mimeType: blob.type || 'application/pdf' };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', blob, name);
  const file = await call(ctx, `${UPLOAD}?uploadType=multipart&fields=id,name`, { method: 'POST', body: form });
  try {
    await call(ctx, `${API}/files/${file.id}/permissions?fields=id`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
  } catch (e) {
    await trash(ctx, file.id).catch(() => {});
    if (e.status === 403) throw Object.assign(new Error('이 Google 계정은 "링크가 있는 모든 사용자" 공유가 막혀 있습니다(학교 계정에서 흔함). 개인 Gmail 계정으로 로그인해 올려 주세요.'), { code: 'drive/share-blocked' });
    throw e;
  }
  return { driveId: file.id, name: file.name };
}

/** Drive 휴지통으로 (30일 뒤 영구 삭제) */
export const trash = (ctx, id) => call(ctx, `${API}/files/${encodeURIComponent(id)}?fields=id`, {
  method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }),
});

export const driveReady = (ctx) => !!ctx.cfg?.googleClientId;
