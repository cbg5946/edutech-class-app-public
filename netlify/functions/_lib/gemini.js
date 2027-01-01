// Gemini REST 호출 (SDK 없이 fetch). AI 서비스를 바꿀 때는 이 파일과 ai-grade.js만 고친다.
// 기본 모델은 gemini-3.5-flash-lite (2026-12 확인: 2.5 모델은 새 프로젝트에서 막힐 수 있음). GEMINI_MODEL로 바꾼다.
import { httpError } from './http.js';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const TIMEOUT_MS = 8000;   // Netlify 동기 함수 10초 안에 끝나게

const base = () => (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
export const modelName = () => process.env.GEMINI_MODEL || DEFAULT_MODEL;

/**
 * 응답이 중간에 끊겨 JSON이 깨졌을 때(출력 길이 초과 등) 끝까지 온 items 항목만 살린다.
 * '{"total":20,"items":[{...},{...},{"no":"7",' → { total: 20, items: [{...},{...}] }. 못 살리면 null
 */
export function repairItems(text) {
  const t = String(text || '');
  if (!/"items"\s*:\s*\[/.test(t)) return null;
  let end = t.length;
  for (let k = 0; k < 400; k++) {
    end = t.lastIndexOf('}', end - 1);
    if (end < 0) return null;
    try {
      const data = JSON.parse(`${t.slice(0, end + 1)}]}`);
      return Array.isArray(data?.items) ? data : null;
    } catch { /* 더 앞에서 다시 */ }
  }
  return null;
}

/**
 * JSON 구조 출력으로 한 번 호출한다. 그림은 parts에 { inlineData: { mimeType, data(base64) } }로 넣는다.
 * 돌려줌: { data(파싱한 JSON, 실패하면 null), inputTokens, outputTokens }
 * 오류: 키 없음 503(nokey), 시간 초과 504(timeout), 무료 사용량 제한 429(rate), 그 밖 502(ai)
 */
export async function generateJson({ system, prompt, parts, schema, temperature = 0.2 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw httpError(503, 'AI 채점이 설정되지 않았습니다. Netlify 환경변수 GEMINI_API_KEY를 넣고 다시 배포하세요(INSTALL.md 10절).', 'nokey');
  let res;
  try {
    res = await fetch(`${base()}/v1beta/models/${encodeURIComponent(modelName())}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        // parts: 글과 그림(inlineData)을 섞을 때. 없으면 prompt 글 하나
        contents: [{ role: 'user', parts: parts || [{ text: prompt }] }],
        generationConfig: { temperature, responseMimeType: 'application/json', responseSchema: schema },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw httpError(504, 'AI 응답이 늦습니다. 답안 수를 줄여 다시 시도합니다.', 'timeout');
    throw httpError(502, 'AI 서비스에 연결하지 못했습니다.', 'ai');
  }
  if (res.status === 429) throw httpError(429, 'AI 무료 사용량 제한에 걸렸습니다. 1분쯤 뒤에 다시 누르세요.', 'rate');
  if (!res.ok) {
    // 응답 본문(오류 설명)은 로그에 남기지 않는다(보낸 내용이 섞일 수 있음). 상태 코드만.
    console.error(`gemini HTTP ${res.status}`);
    const hint = res.status === 400 || res.status === 404 ? ' (GEMINI_MODEL 이름이나 키를 확인하세요)' : res.status === 403 ? ' (GEMINI_API_KEY를 확인하세요)' : '';
    throw httpError(502, `AI 서비스 오류(HTTP ${res.status})${hint}`, 'ai');
  }
  const body = await res.json().catch(() => ({}));
  const text = (body.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let data = null;
  try { data = JSON.parse(text); } catch { data = repairItems(text); }
  return {
    data,
    inputTokens: Number(body.usageMetadata?.promptTokenCount) || 0,
    outputTokens: Number(body.usageMetadata?.candidatesTokenCount) || 0,
  };
}
