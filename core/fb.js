// Firebase JS SDK를 CDN에서 불러오는 유일한 파일. 버전을 올릴 때는 이 파일만 고친다.
// 다른 파일은 여기서 가져온 A(app)·Au(auth)·F(firestore)를 ctx로 넘겨받아 쓴다.
export const SDK_VERSION = '13.4.0';
export * as A from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
export * as Au from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
// 푸시 알림(FCM)은 알림을 켤 때만 불러온다(모든 화면에서 받지 않도록 지연 불러오기).
const MESSAGING_URL = 'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js';
export const loadMessaging = () => import(/* @vite-ignore */ MESSAGING_URL);
export * as F from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
