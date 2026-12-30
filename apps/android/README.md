# 万界道友 Android

仅 Android 使用 Capacitor 8，复用 `apps/web` 的 React SPA。iOS 继续从 Safari 安装 PWA。
原生入口是 `BridgeActivity`，应用图标和启动画面来自现有 Web 素材。

| 构建 | 应用 ID | 前端与服务 |
| --- | --- | --- |
| local | `org.daoyou.game.local` | 本机 Vite 热更新，本地 API 和 WebSocket 走 Vite 代理 |
| debug / release | `org.daoyou.game` | APK 内置页面和素材，使用国内线上 API |

## 本地开发

准备 Node 24、仓库锁定的 pnpm、JDK 21、Android SDK Platform 36、Build Tools 35.0.0 和 Platform Tools。按[本地开发说明](../../docs/local-development.md)准备 Docker 和 `env/local.env`。以下命令从仓库根目录开始。

```sh
pnpm install --frozen-lockfile
pnpm run services up -d --wait
pnpm run db:migrate
pnpm run dev
```

保持第一个终端运行，等 API 和 Vite 就绪。启动模拟器或连接已授权 USB 调试的手机，在第二个终端执行

```sh
pnpm run android:dev
```

macOS 脚本从系统 Java 列表选择 JDK 21，默认 SDK 位于 `~/Library/Android/sdk`。
其他环境配置 `JAVA_HOME` 和 `ANDROID_HOME`。有多个设备时用
`ANDROID_SERIAL=emulator-5554 pnpm run android:dev` 选择目标。

- 脚本更新 Capacitor 插件，设置 `adb reverse tcp:5174 tcp:5174`，构建并打开「万界道友·本地」。无需将 Vite 暴露到局域网。设备重连后重新运行即可。
- 仅 local 变体允许访问明文回环地址，端口与 `env/local.env` 的 `WEB_PORT=5174` 对应。保持本地 `VITE_API_BASE_URL` 未设置，使用 Vite 代理。调试版只用本地测试账号。
- 修改 React 和 CSS 后直接看热更新。Chrome 打开 `chrome://inspect/#devices` 查看 WebView 控制台、网络与调试断点。原生断点可用 Android Studio 打开本目录，选择 local 变体。改原生代码或插件后重新运行调试命令。
- 结束调试时关闭应用、停止开发服务，可用 `adb reverse --remove tcp:5174` 取消端口转发。

## 构建内置资源版

每次前端或插件变更都要重新同步。首次使用 Android Studio 也要先同步，生成插件路径、资源和配置。macOS 可用以下命令。

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
pnpm run android:sync
cd apps/android
./gradlew :app:assembleDebug :app:assembleRelease :app:lintDebug :app:lintLocal
```

- 同步命令先构建 Web 依赖，再将 Vite 的 `dist-android` 复制到 Android assets。普通 Web 的 `dist` 和 PWA Service Worker 独立构建。
- [主配置](../web/capacitor.config.json)的 hostname 是内置资源的 HTTPS 来源，与国内站一致，沿用登录、CORS 和 WebSocket 的站点配置。[local 变体](app/build.gradle)从同一份配置生成调试配置，仅在本地加入 Vite 地址和 WebView 调试选项。内置资源版进入游戏仍需联网，网页更新后需要重新构建 APK。
- `app/build/outputs/apk/debug/app-debug.apk` 是连接线上服务的调试签名包。勿使用本地测试凭据。正式包 `app/build/outputs/apk/release/app-release-unsigned.apk` 需通过 Android Studio 或 apksigner 签名。升级须沿用签名并递增 versionCode，不提交密钥和密码。
- Android 客户端使用邮箱验证码或密码登录，GitHub 授权和绑定保留在网页。系统浏览器和应用不共享 Cookie。
