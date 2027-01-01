// 새 학년 초기화 (교사만). STAGE9.md.
// 학생 ID가 번호(s01)라서 지우지 않으면 내년 같은 번호의 학생·학부모가 올해 기록을 보게 된다.
// 지우는 것(교사 결정 2026-12-11): 학생 개인 기록(답안·채점 결과·AI 제안·성취 수준·공지 읽음/제출·서명·푸시 기기)
//   + 학습지·정답·공지 + 교우 관계 조사 전부(회차·응답·신호·확인 기록, 12단계) + 출결 기록·확정 표시(13단계)
//   + 단원평가 시험·정답지·응시·결과·보호자 안내문·학기 안내서(18·20단계) + 보호자 개인정보 동의 기록(26단계). 남기는 것: 탭·링크·일정·명단·설정·성취기준·AI 사용량·문항 은행·오개념 사전.
// Drive 파일은 교사 브라우저가 지운다(서버는 교사 Drive에 접근하지 않음).
// 함수 실행 시간 제한(10초) 때문에 한 번에 MAX_PER_CALL개까지 지우고 more:true를 돌려준다. 화면이 끝날 때까지 다시 부른다.
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';

export const RESET_COLLECTIONS = ['submissions', 'results', 'aiSuggestions', 'summaries', 'noticeReads', 'noticeReplies', 'pushTokens', 'pushDevices', 'answerKeys', 'worksheets', 'notices', 'surveyPeers', 'surveyCare', 'surveyFlags', 'surveyFollow', 'surveyRounds', 'attendance', 'attendanceDays', 'notes', 'diary', 'exams', 'examKeys', 'examAttempts', 'examResults', 'parentReports', 'termReports', 'termReportsPub', 'consents'];
export const CONFIRM_WORD = '초기화';
const MAX_PER_CALL = 1200;

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    if (body?.confirm !== CONFIRM_WORD) throw httpError(400, `확인 글자 '${CONFIRM_WORD}'가 필요합니다.`);
    const db = getFirestore(adminApp());
    let deleted = 0;
    for (const col of RESET_COLLECTIONS) {
      while (deleted < MAX_PER_CALL) {
        const snap = await db.collection(col).limit(400).get();
        if (snap.empty) break;
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deleted += snap.size;
      }
      if (deleted >= MAX_PER_CALL) {
        console.log(`term-reset partial deleted=${deleted}`);
        return json(200, { deleted, more: true });
      }
    }
    console.log(`term-reset done deleted=${deleted}`);
    return json(200, { deleted, more: false });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/term-reset' };
