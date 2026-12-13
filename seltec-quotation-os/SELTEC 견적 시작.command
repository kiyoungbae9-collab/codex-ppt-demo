#!/bin/zsh
# Mac 에서 더블클릭으로 SELTEC Quotation OS 실행 (처음 한 번 npm install · npm run build 필요)
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HOST=127.0.0.1   # 이 Mac 에서만 접속. 사내 다른 PC 에서도 쓰려면 이 줄을 지우세요.
export PORT=8080
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "이미 실행 중입니다. 브라우저를 엽니다."
  open "http://localhost:$PORT"
  exit 0
fi
(sleep 2 && open "http://localhost:$PORT") &
npm start
