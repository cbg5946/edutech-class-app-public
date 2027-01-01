// 학부모 앱 새 소식(N)의 계산 부분(화면·Firebase 없이 테스트할 수 있게 분리). 읽고 쓰는 쪽은 parentnews.js

/** 메인 아이콘·사이드바에 나오는 항목(순서대로) */
export const PARENT_APPS = [
  { key: 'diary', icon: 'bag', label: '알림장', hash: '#/parent/diary' },
  { key: 'notices', icon: 'notice', label: '공지사항', hash: '#/parent/notices' },
  { key: 'schedule', icon: 'calendar', label: '학급 일정', hash: '#/parent/schedule' },   // 선생님이 공개한 일정만(core/classschedule.js)
  { key: 'reports', icon: 'target', label: '단원평가 안내', hash: '#/parent/reports' },
  { key: 'term', icon: 'book', label: '학기 안내서', hash: '#/parent/term' },
  { key: 'ws', icon: 'doc', label: '학습지 결과', hash: '#/parent/ws' },
  { key: 'meal', icon: 'meal', label: '급식', hash: '#/meal' },   // core/meal.js
];

/** 마지막으로 본 시각(그 항목의 가장 새 자료 시각) 이후의 자료 수 */
export const countNew = (stamps, seenAt) => stamps.filter((t) => t > Number(seenAt || 0)).length;
/** 열었을 때 기록할 값: 지금 있는 자료 중 가장 새 시각(기기 시계와 상관없음) */
export const latestStamp = (stamps) => Math.max(0, ...stamps);
