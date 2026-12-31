# 체스 코치 (시험판)

폰 카메라로 실제 체스판을 보고 말로 훈수를 두거나, 화면에서 AI와 혼자 연습하는 정적 웹앱. 서버가 없다.

- `docs/vision.js` 고정된 카메라의 전후 화면을 칸별로 비교해 합법수를 고른다.
- `docs/engine.js` Stockfish 19 lite (브라우저 안에서 실행).
- `docs/live.js` Gemini Live 음성 연결(마이크는 버튼을 누를 때만, 또는 "코치"라고 부를 때만 응답), 애매할 때 `gemini-3.8-flash`로 사진 확인.
- `docs/app.js` 화면, 게임 진행, 코치 지시문과 도구.
- `docs/log.js` 기보, 판 사진, 코치 말, 오류를 브라우저에만 기록. `test/readlog.py`로 읽는다.
- 로그 서버: `#log=코드`를 붙여 연 폰에서만 Firestore `chessLogs/코드/batches`로 글을 보낸다. 사진은 문제 표시 때만. 규칙은 `firebase/chess-logs.rules`, 읽기는 `test/livelog.py`. 코드는 저장소에 올리지 않는다.

## 열기
카메라는 https 또는 localhost에서만 열린다.

- 맥에서: `cd docs && python3 -m http.server 8000` 후 Chrome에서 http://localhost:8000
- 안드로이드 폰을 USB로 연결해서: 위 서버를 켠 채 `adb reverse tcp:8000 tcp:8000`, 폰 Chrome에서 http://localhost:8000

Gemini API 키는 화면에 입력하며 그 브라우저의 localStorage에만 저장된다.

## 시험
`pip install playwright && playwright install chromium`, 그다음 `python3 test/run.py moves`, `flow`, `solo`.
가짜 카메라와 가짜 Gemini 서버를 쓰므로 키가 필요 없다.

## 라이선스
`vendor/`의 Stockfish.js는 GPL-3.0 (소스: https://github.com/nmrugg/stockfish.js), chess.js는 BSD-2-Clause.
