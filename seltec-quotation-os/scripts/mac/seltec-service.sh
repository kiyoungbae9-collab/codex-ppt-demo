#!/bin/zsh
# SELTEC Quotation OS — Mac 자동 실행(로그인하면 터미널 창 없이 서버가 켜짐) + 바탕화면 앱 아이콘
#
#   zsh scripts/mac/seltec-service.sh install     자동 실행 등록 + 바로 시작
#   zsh scripts/mac/seltec-service.sh uninstall   자동 실행 해제 (서버 중지)
#   zsh scripts/mac/seltec-service.sh restart     서버 다시 시작 (업데이트 후)
#   zsh scripts/mac/seltec-service.sh status      상태 확인
#   zsh scripts/mac/seltec-service.sh desktop-app 바탕화면에 「SELTEC 견적」 앱 만들기
#
# - 서버는 이 Mac 안(127.0.0.1:8080)에서만 열린다. 핸드폰·다른 PC 는 원격 접속 도구(README 참고)를 통해 접속.
# - 전원 어댑터가 연결돼 있는 동안 Mac 이 잠자기에 들지 않게 한다(caffeinate -s). 화면은 꺼져도 된다.
#   덮개를 닫으면(외부 모니터 없이) Mac 은 잠자므로 그동안 다른 기기에서 접속할 수 없다.
# - 기록: data/logs/server.log
set -e
cd "$(dirname "$0")/../.."
APP_DIR="$(pwd)"
# 운영을 다른 서버로 옮긴 옛 사본(data/MOVED.txt)에서는 켜거나 아이콘을 다시 만들지 않는다 (README「옛 사본 잠그기」)
if [ -f "$APP_DIR/data/MOVED.txt" ]; then
  case "${1:-status}" in
    install|restart|desktop-app)
      echo; cat "$APP_DIR/data/MOVED.txt"; echo
      echo "(data/MOVED.txt 파일이 있어 이 컴퓨터에서는 '$1' 을(를) 하지 않습니다)"
      exit 1 ;;
  esac
fi
LABEL="kr.seltec.quotation"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_NUM="$(id -u)"
PORT="${PORT:-8080}"
NODE_BIN="$(command -v node || true)"
[ -z "$NODE_BIN" ] && [ -x /opt/homebrew/bin/node ] && NODE_BIN=/opt/homebrew/bin/node
[ -z "$NODE_BIN" ] && [ -x /usr/local/bin/node ] && NODE_BIN=/usr/local/bin/node

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<< "$1"; }

install_service() {
  [ -z "$NODE_BIN" ] && { echo "node 를 찾을 수 없습니다. Node.js 22 이상을 설치하세요."; exit 1; }
  [ -f web/dist/index.html ] || { echo "web/dist 가 없습니다. 먼저 npm run build 를 실행하세요."; exit 1; }
  mkdir -p data/logs "$HOME/Library/LaunchAgents"
  if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 && ! launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1; then
    echo "포트 $PORT 을(를) 다른 프로그램이 쓰고 있습니다. 터미널에서 실행 중인 견적 서버를 먼저 종료하세요(Ctrl+C)."
    exit 1
  fi
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/caffeinate</string>
    <string>-s</string>
    <string>$(xml "$NODE_BIN")</string>
    <string>--disable-warning=ExperimentalWarning</string>
    <string>server/index.js</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$APP_DIR")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOST</key><string>127.0.0.1</string>
    <key>PORT</key><string>$PORT</string>
    <key>TZ</key><string>Asia/Seoul</string>
    <key>PATH</key><string>$(xml "$(dirname "$NODE_BIN")"):/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$(xml "$APP_DIR/data/logs/server.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$APP_DIR/data/logs/server.log")</string>
</dict>
</plist>
PLIST
  plutil -lint "$PLIST" >/dev/null
  launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$UID_NUM" "$PLIST"
  wait_up && echo "자동 실행 등록 완료: http://localhost:$PORT (로그인할 때마다 자동으로 켜집니다)"
}

wait_up() {
  for _ in {1..20}; do
    curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "서버가 응답하지 않습니다. data/logs/server.log 를 확인하세요."
  return 1
}

case "${1:-status}" in
  install) install_service ;;
  uninstall)
    launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "자동 실행을 해제했습니다." ;;
  restart)
    launchctl kickstart -k "gui/$UID_NUM/$LABEL"
    wait_up && echo "다시 시작했습니다." ;;
  status)
    if launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1; then
      launchctl print "gui/$UID_NUM/$LABEL" | grep -E "state =|pid =|last exit code" || true
      curl -fsS "http://127.0.0.1:$PORT/api/health" && echo
    else
      echo "자동 실행이 등록되어 있지 않습니다. (install 로 등록)"
    fi ;;
  desktop-app)
    APP="$HOME/Desktop/SELTEC 견적.app"
    TMP="$(mktemp -d)"
    cat > "$TMP/main.applescript" <<OSA
-- SELTEC 견적: 서버가 꺼져 있으면 깨운 뒤 브라우저로 견적 화면을 연다
try
  do shell script "/usr/bin/curl -fsS --max-time 2 http://127.0.0.1:$PORT/api/health >/dev/null || /bin/launchctl kickstart gui/\$(/usr/bin/id -u)/$LABEL"
end try
delay 0.3
open location "http://localhost:$PORT/#/dashboard"
OSA
    rm -rf "$APP"
    osacompile -o "$APP" "$TMP/main.applescript"
    mkdir "$TMP/icon.iconset"
    SRC=web/public/icons/mac-icon-1024.png
    for s in 16 32 128 256 512; do
      sips -z $s $s "$SRC" --out "$TMP/icon.iconset/icon_${s}x${s}.png" >/dev/null
      sips -z $((s * 2)) $((s * 2)) "$SRC" --out "$TMP/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
    done
    iconutil -c icns "$TMP/icon.iconset" -o "$APP/Contents/Resources/applet.icns"
    rm -f "$APP/Contents/Resources/Assets.car"
    /usr/libexec/PlistBuddy -c "Delete :CFBundleIconName" "$APP/Contents/Info.plist" 2>/dev/null || true
    /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier kr.seltec.quotation.launcher" "$APP/Contents/Info.plist" 2>/dev/null || true
    codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
    touch "$APP"
    rm -rf "$TMP"
    echo "바탕화면에 「SELTEC 견적」 앱을 만들었습니다. Dock 으로 끌어다 놓아도 됩니다." ;;
  *) echo "사용법: zsh scripts/mac/seltec-service.sh install|uninstall|restart|status|desktop-app"; exit 1 ;;
esac
