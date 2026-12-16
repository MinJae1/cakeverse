# 포크와 케이크 (cakeverse)

6~16명이 같은 링크에 접속해 함께 하는 마피아류 온라인 추리 게임입니다.
포크·케이크(녹차, 초코, 과일, 크레이프, 생일, 디스플레이, 당근)·일반인 역할로 밤에는 능력을 쓰고, 낮에는 토론과 검사실 투표를 합니다.

원작 규칙 만든이: 여시는 이사중 내별빛

## Render에 배포하기

1. [Render](https://render.com)에서 **New → Web Service**를 누르고 이 저장소를 연결합니다.
2. 설정
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `node server.js`
   - Instance Type: Free
3. 배포가 끝나면 나오는 주소(`https://….onrender.com`)를 친구들에게 보내면 됩니다.

- 여러 팀이 따로 하려면 주소 뒤에 `?room=이름`을 붙이세요 (예: `…onrender.com/?room=friday`).
- 무료 요금제는 15분 동안 접속이 없으면 잠들고, 다음 접속 때 깨어나는 데 1분쯤 걸립니다.

## 로컬에서 실행

```
npm install
npm start
```

http://localhost:3000 에서 열립니다 (`PORT` 환경 변수로 변경 가능).

## 구조

- `index.html` — 게임 화면과 규칙 판정 전부. 진행자 브라우저가 판정을 계산하고, 각 플레이어의 비밀 정보와 밤 행동은 ECDH(P-256) + AES-GCM으로 암호화해 주고받습니다.
- `server.js` — 페이지를 보여 주고 같은 방 사람들끼리 메시지를 중계만 합니다. 역할 정보는 서버도 볼 수 없습니다. 처음 진행을 맡은 사람이 나갈 때까지 다른 사람은 진행자가 될 수 없습니다.
- 같은 `index.html`은 claude.ai 아티팩트에서도 동작합니다: https://claude.ai/artifact/PW8b8RroYf5sJ8QCkGjG3o
