// 학생 앱 메인 아이콘·사이드바에 나오는 항목(순서대로)과 새 소식(N) 계산. 화면·Firebase 없이 테스트한다. 읽고 쓰는 쪽은 studentnews.js
// hidden: 선생님이 열어 줄 때만 보이는 항목(이야기: 열린 조사가 있을 때, 링크: 공개했을 때)
import { countNew, latestStamp } from './parentnewsmodel.js';
export { countNew, latestStamp };

export const STUDENT_APPS = [
  { key: 'diary', icon: 'bag', label: '알림장', hash: '#/diary' },
  { key: 'ws', icon: 'doc', label: '학습지', hash: '#/ws' },
  { key: 'exam', icon: 'target', label: '단원평가', hash: '#/exam' },
  { key: 'schedule', icon: 'calendar', label: '학급 일정', hash: '#/class-schedule' },   // 선생님이 공개한 일정만(core/classschedule.js)
  { key: 'meal', icon: 'meal', label: '급식', hash: '#/meal' },   // core/meal.js
  { key: 'story', icon: 'chat', label: '우리 반 이야기', hash: '#/story', hidden: true },
  { key: 'links', icon: 'link', label: '링크', hash: '#/links', hidden: true },
];

/** N을 세는 항목(서버에 본 시각을 저장하는 항목). 링크는 N 없음 */
export const STUDENT_NEWS_KEYS = ['diary', 'ws', 'exam', 'story'];

/** 주소가 어느 항목 화면인지(그 화면을 열면 N을 지운다). 목록 화면만: 문제 푸는 화면(#/ws/ID)은 해당 없음 */
export function appOfHash(hash) {
  const h = String(hash || '').split('?')[0];
  if (h === '#/diary') return 'diary';
  if (h === '#/ws') return 'ws';
  if (h === '#/exam') return 'exam';
  if (h === '#/story' || h.startsWith('#/story/')) return 'story';
  return null;
}
