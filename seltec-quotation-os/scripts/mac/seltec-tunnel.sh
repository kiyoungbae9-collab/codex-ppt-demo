#!/bin/zsh
# SELTEC Quotation OS — Cloudflare 터널: 사무실 밖(핸드폰 LTE·집·다른 PC)에서 견적 앱에 접속
#
#   zsh scripts/mac/seltec-tunnel.sh login                 브라우저가 열리면 Cloudflare 에서 도메인 선택 → 승인 (처음 한 번)
#   zsh scripts/mac/seltec-tunnel.sh setup <주소>          예) setup quote.example.com  — 터널 만들기 + 주소 연결 + 자동 실행
#   zsh scripts/mac/seltec-tunnel.sh status | restart | uninstall
#
# 반드시 Cloudflare Zero Trust 의 Access 애플리케이션(허용 이메일만 통과)을 먼저 만든 뒤 setup 을 실행한다.
# 견적 앱 서버는 계속 이 Mac 안(127.0.0.1:8080)에서만 열려 있고, 바깥 접속은 Cloudflare 를 거쳐 터널로만 들어온다.
# Cloudflare 인증 파일은 ~/.cloudflared 에 저장된다(저장소·data 폴더에는 넣지 않음).
set -e
cd "$(dirname "$0")/../.."
APP_DIR="$(pwd)"
# 운영을 다른 서버로 옮긴 옛 사본(data/MOVED.txt)에서는 켜거나 아이콘을 다시 만들지 않는다 (README 5-6)
if [ -f "$APP_DIR/data/MOVED.txt" ]; then
  case "${1:-status}" in
    setup|restart)
      echo; cat "$APP_DIR/data/MOVED.txt"; echo
      echo "(data/MOVED.txt 파일이 있어 이 컴퓨터에서는 '$1' 을(를) 하지 않습니다)"
      exit 1 ;;
  esac
fi
NAME="seltec-quotation"
LABEL="kr.seltec.tunnel"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
CONF="$HOME/.cloudflared/$NAME.yml"
UID_NUM="$(id -u)"
PORT="${PORT:-8080}"
CF="$(command -v cloudflared || true)"
[ -z "$CF" ] && [ -x /opt/homebrew/bin/cloudflared ] && CF=/opt/homebrew/bin/cloudflared
[ -z "$CF" ] && { echo "cloudflared 가 없습니다: brew install cloudflared"; exit 1; }

tunnel_id() { "$CF" tunnel list --name "$NAME" --output json 2>/dev/null | /usr/bin/python3 -c 'import json,sys; d=json.load(sys.stdin) or []; print(d[0]["id"] if d else "")'; }

case "${1:-status}" in
  login)
    [ -f "$HOME/.cloudflared/cert.pem" ] && { echo "이미 로그인되어 있습니다 (~/.cloudflared/cert.pem)."; exit 0; }
    "$CF" tunnel login ;;
  setup)
    HOSTNAME="$2"
    [ -z "$HOSTNAME" ] && { echo "사용법: setup <주소>  예) setup quote.example.com"; exit 1; }
    [ -f "$HOME/.cloudflared/cert.pem" ] || { echo "먼저 login 을 실행하세요."; exit 1; }
    ID="$(tunnel_id)"
    if [ -z "$ID" ]; then "$CF" tunnel create "$NAME" >/dev/null; ID="$(tunnel_id)"; fi
    [ -z "$ID" ] && { echo "터널을 만들지 못했습니다."; exit 1; }
    # 터널 열쇠가 없으면(서버를 옮기며 지운 경우 등) Cloudflare 에서 다시 받는다
    [ -f "$HOME/.cloudflared/$ID.json" ] || "$CF" tunnel token --cred-file "$HOME/.cloudflared/$ID.json" "$ID"
    "$CF" tunnel route dns "$NAME" "$HOSTNAME"
    cat > "$CONF" <<YML
# SELTEC 견적 앱 Cloudflare 터널 (scripts/mac/seltec-tunnel.sh 가 만듦)
tunnel: $ID
credentials-file: $HOME/.cloudflared/$ID.json
ingress:
  - hostname: $HOSTNAME
    service: http://127.0.0.1:$PORT
  - service: http_status:404
YML
    "$CF" tunnel ingress validate --config "$CONF" >/dev/null
    mkdir -p data/logs "$HOME/Library/LaunchAgents"
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$CF</string>
    <string>--no-autoupdate</string>
    <string>tunnel</string>
    <string>--config</string>
    <string>$CONF</string>
    <string>run</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$APP_DIR/data/logs/tunnel.log</string>
  <key>StandardErrorPath</key><string>$APP_DIR/data/logs/tunnel.log</string>
</dict>
</plist>
PLIST
    plutil -lint "$PLIST" >/dev/null
    launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
    launchctl bootstrap "gui/$UID_NUM" "$PLIST"
    echo "터널 연결 완료: https://$HOSTNAME  (Mac 에 로그인하면 자동으로 연결됩니다)" ;;
  restart) launchctl kickstart -k "gui/$UID_NUM/$LABEL" && echo "터널을 다시 시작했습니다." ;;
  status)
    if launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1; then
      launchctl print "gui/$UID_NUM/$LABEL" | grep -E "^\s*state =|pid =" | head -2
      "$CF" tunnel info "$NAME" 2>/dev/null | tail -n +1 | head -8 || true
    else
      echo "터널 자동 실행이 등록되어 있지 않습니다."
    fi ;;
  uninstall)
    launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "터널 자동 실행을 해제했습니다. (Cloudflare 의 터널·주소 기록은 대시보드에서 지울 수 있습니다)" ;;
  *) echo "사용법: zsh scripts/mac/seltec-tunnel.sh login|setup <주소>|status|restart|uninstall"; exit 1 ;;
esac
