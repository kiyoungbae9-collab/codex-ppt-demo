#!/bin/zsh
# 견적 앱 비밀번호를 잊었을 때: 이 파일을 더블클릭 → 아이디와 새 비밀번호를 입력합니다.
# 서버가 켜져 있어도 됩니다. 바꾸면 그 사람의 모든 기기 로그인이 끊깁니다.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
node --disable-warning=ExperimentalWarning scripts/reset-password.js
echo
read -k1 "?아무 키나 누르면 창을 닫습니다..."
