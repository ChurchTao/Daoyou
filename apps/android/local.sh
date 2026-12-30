#!/bin/sh
# Run alongside pnpm run dev. Keep the WebView on the same origin as local browsers.
set -eu
cd "$(dirname "$0")"

if [ "$(uname)" = Darwin ]; then
  export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
  export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
fi
export PATH="${ANDROID_HOME:?Set ANDROID_HOME}/platform-tools:$PATH"

curl -fsS -o /dev/null http://127.0.0.1:5174/@vite/client || {
  echo '请先在另一个终端运行 pnpm run dev，等待本地 Vite 在 5174 端口启动。' >&2
  exit 1
}
adb reverse tcp:5174 tcp:5174

# cap update writes plugin metadata without copying the production web bundle.
mkdir -p app/src/main/assets/public
(cd ../web && pnpm exec cap update android)
./gradlew :app:assembleLocal
adb install -r app/build/outputs/apk/local/app-local.apk
adb shell am start -W -n org.daoyou.game.local/org.daoyou.game.MainActivity
