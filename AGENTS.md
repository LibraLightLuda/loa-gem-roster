# 원정대 보석실 개발 지침

## 개발 환경

- Node.js 22.13 이상에서 저장소 루트의 `npm ci`로 개발 도구를 설치합니다.
- `npm start`로 `http://127.0.0.1:4188`에서 확인합니다. 로컬 서버는 메모리 SQLite에 기존 D1 마이그레이션을 적용합니다.
- 화면은 `site/index.html`, `site/style.css`, `site/app.mjs`에 있습니다. CSS 토큰과 컴포넌트 기준은 [DESIGN.md](DESIGN.md)를 따릅니다.
- 계산은 `site/calculator.mjs`, 전투정보실 파싱·시세·방문 집계는 `server/`가 담당합니다. Cloudflare Pages Functions는 `functions/api/[[path]].js`에서 공용 Worker에 연결됩니다. UI 수정 시 이 경계와 기존 API·저장소 계약을 지킵니다.

## 테스트

- `npm test`로 계산, 프로필 파싱, 가격, 방문자 회귀를 확인합니다.
- 첫 브라우저 테스트 전에 `npx playwright install chromium`을 실행합니다. 이미 설치된 Chrome을 쓸 때는 `PLAYWRIGHT_CHANNEL=chrome`을 설정합니다.
- `npm run test:browser`로 1440px·390px·320px에서 검색, 장착, 합산, 구매, 직접 입력 흐름을 확인합니다. 테스트 서버는 4279 포트에서 실행하며 로스터·시세·방문 데이터는 Playwright 응답으로 재현합니다.
- `UI_EVIDENCE_DIR`에 출력 경로를 지정하면 데스크톱·모바일의 주요 상태를 캡처합니다. 전후 비교에는 동일한 픽스처와 뷰포트를 사용합니다.

## 변경과 배포

- 검증 기반, 화면 변경, 후속 수정은 검토·되돌리기 쉬운 커밋으로 나눕니다. 작업 요약에 검증한 환경과 남은 검증을 기록합니다.
- 화면을 수정했다면 HTML의 CSS·JS 리소스 버전도 확인합니다. 공개 GitHub Pages와 Cloudflare의 상대 에셋 경로와 기존 API 경로를 보존합니다.
- 원정대 보석실의 서비스 변경은 작업 브랜치에서 검증한 뒤 GitHub `main`에 올리고 라이브 배포까지 진행합니다. 배포 후 [공개 사이트](https://roster-gem-planner.pages.dev/)에서 변경 사항을 확인합니다.
- GitHub Actions에서 Cloudflare 배포가 건너뛰어지면 저장소 루트에서 `npx --yes wrangler@4.170.0 pages deploy site --project-name roster-gem-planner --branch main`으로 직접 배포합니다.

[AGENTS.md 형식 참고](https://github.com/agentsmd/agents.md)
