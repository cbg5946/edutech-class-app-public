// 공개 설정을 화면에 전달한다. 비밀 값(서비스 계정, API 키, 교사 이메일)은 절대 넣지 않는다.
import { json } from './_lib/http.js';

export default async () => {
  let firebase;
  try {
    firebase = JSON.parse(process.env.FIREBASE_WEB_CONFIG || '');
  } catch {
    return json(500, { error: 'FIREBASE_WEB_CONFIG 환경변수가 없거나 JSON 형식이 아닙니다.' });
  }
  return json(200, {
    firebase,
    // 웹 푸시용 공개 키(Firebase 콘솔 > 프로젝트 설정 > 클라우드 메시징 > 웹 푸시 인증서). 비어 있으면 알림 켜기가 숨겨진다.
    fcmVapidKey: process.env.FCM_VAPID_KEY || '',
    googleClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    // AI 채점: 키 자체는 보내지 않고 설정 여부와 월 한도만
    ai: { enabled: !!process.env.GEMINI_API_KEY, monthlyLimit: Number(process.env.AI_MONTHLY_LIMIT) > 0 ? Math.floor(Number(process.env.AI_MONTHLY_LIMIT)) : 300 },
    version: (process.env.COMMIT_REF || 'dev').slice(0, 7),
  });
};

export const config = { path: '/api/config' };
