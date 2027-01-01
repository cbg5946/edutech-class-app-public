#!/bin/sh
# Netlify "ignore" 명령: exit 0 = 이번 빌드 건너뜀, exit 1 = 빌드 진행.
# 운영(production) 배포는 크레딧(배포 1회당 15)을 쓰므로,
# 화면·서버 함수·빌드 설정이 바뀌지 않은 커밋(문서·테스트만 바뀐 커밋)은 운영 배포를 건너뛴다.
# 확실하지 않으면 항상 빌드한다(배포가 빠지는 것보다 크레딧 1회가 낫다).

# 배포 미리보기·브랜치 배포는 크레딧을 쓰지 않으므로 항상 빌드한다.
if [ "$CONTEXT" != "production" ]; then
  echo "[ignore] $CONTEXT 배포: 빌드 진행"
  exit 1
fi

# 비교할 이전 커밋이 없거나 같은 커밋을 다시 배포하는 경우(수동 Trigger deploy 등)는 빌드한다.
if [ -z "$CACHED_COMMIT_REF" ] || [ "$CACHED_COMMIT_REF" = "$COMMIT_REF" ]; then
  echo "[ignore] 비교 대상 없음 또는 같은 커밋: 빌드 진행"
  exit 1
fi

git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- \
  index.html student.html student.webmanifest parent.html parent.webmanifest k.html w.html v.html q.html 404.html push-sw.js kit-sw.js manifest.webmanifest icons core features styles netlify netlify.toml data package.json package-lock.json .nvmrc scripts/netlify-ignore.sh
status=$?

if [ "$status" -eq 0 ]; then
  echo "[ignore] 앱 파일 변경 없음(문서·테스트만 바뀜): 운영 배포 건너뜀"
  exit 0
fi
echo "[ignore] 앱 파일 변경 있음(또는 비교 실패, 코드 $status): 빌드 진행"
exit 1
