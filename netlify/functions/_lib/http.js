// 서버 함수 공통 응답 도우미. firebase-admin을 불러오지 않는다(설정 함수가 가볍고 안전하게 뜨도록).
export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** code: 화면이 구분할 짧은 이름(예: 'limit', 'rate'). 응답 본문에 함께 넣는다. */
export function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, ...(code ? { reason: code } : {}) });
}

export function errorResponse(e) {
  if (e.status) return json(e.status, { error: e.message, ...(e.reason ? { code: e.reason } : {}) });
  console.error(e);
  return json(500, { error: '서버 오류가 났습니다.' });
}
