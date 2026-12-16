# Nook

우리끼리의 아늑한 실시간 메신저. 아이폰·갤럭시에서 홈 화면에 추가해 앱처럼 써요.

## 지금 되는 것

- 회원가입·로그인 (아이디 + 비밀번호), 프로필 사진·이름·상태 메시지
- **친구 요청**: 아이디로 요청 → 상대 화면에 바로 수락/거절 창, 서로 요청하면 바로 친구
- 1:1 채팅과 **그룹 채팅** (만들기, 친구 초대, 나가기)
- 실시간 전송, 읽으면 줄어드는 **1** (그룹은 안 읽은 사람 수), **입력 중** 표시 (그룹은 누가 입력 중인지)
- **사진·동영상·파일** 보내기 (사진은 자동으로 줄여서, 파일 하나 25MB까지), 사진 크게 보기
- **접속 중**은 앱을 화면에 띄워 보고 있을 때만, 아니면 "마지막 접속 ○분/시간/일 전"
- **푸시 알림**: 앱을 꺼도 새 메시지·친구 요청 알림, 앱 아이콘에 안 읽은 수
  - 아이폰은 홈 화면에 추가한 Nook에서만 받을 수 있어요 (iOS 16.4 이상)
- 반응형(폰은 한 화면, 태블릿·PC는 목록+채팅 나란히), 다크 모드, 홈 화면 설치(PWA)

### 저장 공간

사진·파일은 Cloudflare Durable Objects에 1MB씩 나눠 저장해요. 무료 플랜은 계정 전체 5GB까지예요.

## 구조

```
index.html, css/, js/      앱 화면 (GitHub Pages)
js/config.js               서버 주소 설정
sw.js, manifest.webmanifest, icons/   홈 화면 설치용
worker/                    실시간 서버 (Cloudflare Workers + Durable Objects)
.github/workflows/         worker/ 가 바뀌면 서버를 자동 배포
```

서버는 채팅방마다 작은 서버(Durable Object)를 하나씩 두고, 메시지를 받으면 메모리에서 바로 방에 있는 사람에게 보낸 뒤 저장해요. 그래서 전송과 읽음 표시가 거의 즉시 보여요.

## 처음 한 번만 할 일

### 1. Cloudflare 준비

1. [dash.cloudflare.com](https://dash.cloudflare.com) 에서 무료로 가입해요.
2. 왼쪽 메뉴 **Workers & Pages** 에 한 번 들어가요. 처음 들어가면 `○○○.workers.dev` 주소가 만들어져요.
3. 같은 화면 오른쪽에 있는 **Account ID** 를 복사해 둬요.
4. 오른쪽 위 프로필 › **My Profile** › **API Tokens** › **Create Token** › **Edit Cloudflare Workers** 템플릿 › **Use template** › 맨 아래 **Continue to summary** › **Create Token**. 나온 토큰을 복사해요. (한 번만 보여 줘요)

### 2. GitHub에 비밀값 넣기

이 저장소 **Settings › Secrets and variables › Actions › New repository secret** 에서 두 개를 추가해요.

| 이름 | 값 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 1-4에서 만든 토큰 |
| `CLOUDFLARE_ACCOUNT_ID` | 1-3에서 복사한 Account ID |

### 3. 서버 배포

**Actions** 탭 › **서버 배포 (Cloudflare)** › **Run workflow**. 초록색 체크가 뜨면 끝이에요.
로그의 `Deploy` 단계에 `https://nook-api.○○○.workers.dev` 주소가 나와요.

### 4. 앱 화면 켜기

**Settings › Pages** › Source: **Deploy from a branch** › Branch: **main**, 폴더 **/ (root)** › **Save**.
1~2분 뒤 `https://v5apps.github.io/nook/` 에서 열려요.

### 5. 서버 주소 연결

`js/config.js` 의 `apiBase` 에 3번 주소를 넣으면 모두가 따로 입력하지 않아도 돼요.
(비워 두면 로그인 화면에서 서버 주소를 직접 입력할 수 있어요.)

## 홈 화면에 설치하기

- **아이폰**: 사파리로 열고 › 공유 버튼 › **홈 화면에 추가**
- **갤럭시**: 크롬으로 열고 › 메뉴 › **홈 화면에 추가** (또는 **앱 설치**)

## 내 컴퓨터에서 실행해 보기

```bash
cd worker && npm install && npx wrangler dev   # 서버: http://127.0.0.1:8787
python3 -m http.server 8080                     # 앱:   http://127.0.0.1:8080
```

로그인 화면의 서버 주소에 `http://127.0.0.1:8787` 을 넣으면 돼요.
