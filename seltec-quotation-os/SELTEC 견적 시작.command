#!/bin/zsh
# Mac 에서 더블클릭으로 SELTEC Quotation OS 실행 (처음 한 번 npm install · npm run build 필요)
# 자동 실행을 등록했다면(zsh scripts/mac/seltec-service.sh install) 이 파일 대신 바탕화면 「SELTEC 견적」 앱을 쓰세요.
cd "$(dirname "$0")"
if [ -f data/MOVED.txt ]; then   # 운영을 다른 서버로 옮긴 옛 사본은 켜지 않는다 (README「옛 사본 잠그기」)
  echo; cat data/MOVED.txt; echo
  echo "(data/MOVED.txt 파일이 있어 이 컴퓨터에서는 견적 앱을 켜지 않습니다)"
  read -k1 "?아무 키나 누르면 창을 닫습니다..."
  exit 1
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HOST=127.0.0.1   # 이 Mac 에서만 접속. 사내 다른 PC 에서도 쓰려면 이 줄을 지우세요.
export PORT=8080
if launchctl print "gui/$(id -u)/kr.seltec.quotation" >/dev/null 2>&1; then
  launchctl kickstart "gui/$(id -u)/kr.seltec.quotation" 2>/dev/null
  sleep 1
  open "http://localhost:$PORT"
  exit 0
fi
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "이미 실행 중입니다. 브라우저를 엽니다."
  open "http://localhost:$PORT"
  exit 0
fi
(sleep 2 && open "http://localhost:$PORT") &
npm start
