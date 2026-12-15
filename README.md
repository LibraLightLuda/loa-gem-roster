# 원정대 보석실

로스트아크 캐릭터의 닉네임으로 같은 서버 원정대에 공개된 장착 보석을 찾아, 2부 변환 후 채울 수 있는 11슬롯을 계산합니다.

- [웹사이트](https://roster-gem-planner.pages.dev/)
- [릴리스](https://github.com/LibraLightLuda/loa-gem-roster/releases)
- [로스트아크 2부 공식 공지](https://lostark.game.onstove.com/News/Notice/Views/13608)

## 집계와 계산

- 공식 전투정보실에서 같은 서버에 공개된 캐릭터와 장착 보석 중 거래 가능 표시가 있는 보석을 집계합니다. 미장착·창고 보석은 화면에서 직접 수량을 입력해 보완할 수 있습니다. 조회 실패와 거래 가능 여부를 판별하지 못한 수량은 표시합니다.
- 겁화·작열·광휘는 같은 레벨 광휘로 이관됩니다. 3티어 멸화·홍염은 두 레벨 낮은 광휘로 이관됩니다. 1~2레벨 멸화·홍염은 업데이트 전에 합성하여 3레벨을 만들 수 있는 수량만 계산합니다.
- 광휘는 같은 레벨 3개를 합성해 한 단계 올립니다. 광휘 10레벨 3개는 성휘 1레벨, 성휘 1레벨 2개는 성휘 2레벨이 됩니다.
- 기본 계산은 채울 수 있는 슬롯의 최저 레벨부터 최대화합니다. 예를 들어 11슬롯을 성휘 1레벨로 모두 채운 뒤 남는 보석으로 가능한 만큼 성휘 2레벨을 만듭니다.
- **고점 우선**을 체크하면 최저 장착 등급에 맞춰 채울 수 있는 칸을 모두 확보합니다. **고점 보석 수**가 전체면 앞에서부터 하나씩 최대로 올립니다. 2개를 선택하면 앞 2개를 최대로 올린 뒤 나머지 9칸은 가장 낮은 레벨부터 골고루 올립니다. 합성 때문에 장착 수가 줄어들지 않습니다.
- 광휘·겁화·작열·멸화·홍염은 [로스트아크 공식 CDN](https://cdn-lostark.game.onstove.com/efui_iconatlas/use/use_13_55.png)의 레벨별 PNG를 원본 그대로 표시합니다. [2부 공식 방송의 보석 슬라이드](https://www.youtube.com/watch?v=xgjuGnoQl0o&t=5900s)에서는 성휘 아이콘을 확인할 수 없어 별 기호로 표시합니다.
- 복원 가능한 광휘는 복원 후 거래할 수 있는 보석으로 보고 같은 레벨을 합산합니다. 귀속 광휘 8레벨은 거래 가능한 광휘 7레벨을 선택한다고 가정해 환산하며, 캐릭터별 내역과 원정대 합계에 표시합니다. 공식 선택 상자 대상은 일부 유료 성장 상품과 낙원 획득분입니다. 공개 프로필에서 모든 보석의 획득처를 확인할 수는 없습니다.
- 검색 결과에서 캐릭터별 장착 아이템 레벨을 확인할 수 있습니다. 성공한 검색은 사용한 브라우저에만 최신순 20개까지 저장됩니다.
- 공개 프로필은 2부 적용 전 전투정보실 형식으로 검증했습니다. 2부에서 한 보석을 여러 캐릭터가 동시에 착용할 수 있으므로, 신규 형식이 감지되면 중복 집계를 피하기 위해 자동 조회를 중단합니다. 직접 입력은 계속 사용할 수 있습니다.

## 실행

Node.js 22 이상에서 `npm test`로 검증하고 `npm start`로 로컬 사이트를 실행합니다. 기본 주소는 `http://127.0.0.1:4188`입니다.

## Cloudflare Pages 배포

Cloudflare Pages에 `site/`를 올리면 `functions/api/`가 같은 주소의 API 요청을 처리합니다. 원정대 조회, 보석 시세와 방문자 집계에 기존 서버 코드를 사용하며, 시세 캐시와 방문자 기록은 새 사이트의 D1에 저장합니다. 로스트아크 OpenAPI 키 없이 공개 전투정보실을 조회합니다.

GitHub Actions는 `main`에 변경이 들어오고 테스트를 통과하면 Cloudflare Pages에도 배포합니다. 저장소의 Actions 변수 `CLOUDFLARE_ACCOUNT_ID`와, 해당 Cloudflare 계정의 **Cloudflare Pages: Edit** 토큰을 담은 Actions 시크릿 `CLOUDFLARE_API_TOKEN`이 필요합니다. 스키마 변경이 있을 때는 배포 전에 D1 마이그레이션을 적용합니다.

PowerShell에서 직접 배포할 때는 프로젝트 폴더에서 다음 명령을 실행합니다.

```powershell
npm test
npx wrangler d1 migrations apply roster-gem-planner-data --remote
npx wrangler pages deploy site --project-name roster-gem-planner --branch main
```

이전 [GitHub Pages 주소](https://libralightluda.github.io/loa-gem-roster/)에서는 기존 Sites 조회 함수를 사용합니다.
