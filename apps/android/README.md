# 万界道友 Android

仅 Android 使用 Capacitor 9.2.1，复用 `apps/web` 的 React SPA。iOS 继续从 Safari 安装 PWA。
原生入口是 `BridgeActivity`，应用图标和启动画面来自现有 Web 素材。

| 构建 | 应用 ID | 前端与服务 |
| --- | --- | --- |
| local | `org.daoyou.game.local` | 本机 Vite 热更新，本地 API 和 WebSocket 走 Vite 代理 |
| debug / release | `org.daoyou.game` | APK 内置轻量启动器，首次联网下载完整游戏 |

## 本地开发

准备 Node 24、仓库锁定的 pnpm、JDK 21、Android SDK Platform 37.0、Build Tools 37.0.0 和 Platform Tools。按[本地开发说明](../../docs/local-development.md)准备 Docker 和 `env/local.env`。以下命令从仓库根目录开始。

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

## 构建轻量启动器

启动器、插件或原生配置变更后重新同步。普通游戏前端更新只需发布网站。首次使用 Android Studio 也要先同步，生成插件路径、资源和配置。macOS 可用以下命令。

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
# 首次配置见下文。使用和网站签名密钥对应的公钥。
export VITE_ANDROID_OTA_PUBLIC_KEY="$(cat "$HOME/.config/daoyou-ota/public.b64")"
pnpm run android:sync
cd apps/android
./gradlew :app:assembleDebug :app:assembleRelease :app:lintDebug :app:lintLocal
```

- 同步命令独立构建 [启动器](../web/android-launcher/index.html)，仅将 `apps/web/android-launcher/dist` 复制到 APK。未配置有效公钥时构建失败。网站继续构建到 `apps/web/dist`。
- [平台能力模块](../web/src/lib/platform.ts) 在运行时区分浏览器、Android 和本地调试。浏览器沿用 PWA 和 Service Worker，Android 使用原生 API 线路和 Capgo，local 只确认原生启动成功并连接 Vite。
- [主配置](../web/capacitor.config.json)默认使用国内站的 HTTPS 来源，Gradle 同时生成海外配置。[local 变体](app/build.gradle)从同一份配置生成调试配置，仅在本地加入 Vite 地址，WebView 调试跟随 debug 构建设置。进入游戏仍需联网。首次发行支持热更新的 APK 前，按下文配置公钥后再同步。
- `app/build/outputs/apk/debug/app-debug.apk` 是连接线上服务的调试签名包。勿使用本地测试凭据。正式包 `app/build/outputs/apk/release/app-release-unsigned.apk` 需通过 Android Studio 或 apksigner 签名。升级须沿用签名并递增 versionCode，不提交密钥和密码。
- Android 客户端使用邮箱验证码或密码登录，GitHub 授权和绑定保留在网页。系统浏览器和应用不共享 Cookie。

## 正式 APK 签名与官网分发

正式应用 ID 为 `org.daoyou.game`。发行证书 SHA-256 指纹为 `1fe7b95a782a59d29041db8c30974a9cc28d0eb4c7b98d83c43d9889b755307c`。发行密钥与 OTA 密钥独立。密钥库和密码要分别离线备份，不能提交到仓库。更换开发机时恢复原密钥，不能重新生成。

在已配置发行密钥和登录钥匙串的 macOS 上，从仓库根目录执行同步和 Release 构建后签名。正式包与同应用 ID 的调试包签名不同，不能互相覆盖。

```sh
(
  set -e
  signer="$ANDROID_HOME/build-tools/37.0.0/apksigner"
  dir=apps/android/app/build/outputs/apk/release
  export SIGNING_PASSWORD="$(security find-generic-password -a daoyou-release -s org.daoyou.game.release -w)"
  "$signer" sign --ks "$HOME/.config/daoyou-android/release.p12" \
    --ks-key-alias daoyou-release --ks-pass env:SIGNING_PASSWORD \
    --v4-signing-enabled false --out "$dir/daoyou.apk" "$dir/app-release-unsigned.apk"
  unset SIGNING_PASSWORD
  "$signer" verify --verbose --print-certs "$dir/daoyou.apk"
)
```

核对指纹后，将签名产物 `daoyou.apk` 复制到官网仓库 `public/download/daoyou.apk`。先发布官网并核对两站 `/download/daoyou.apk` 的响应头和文件哈希，再发布游戏内的下载入口。日常 OTA 无需替换官网安装包。

## 单 APK 与双站热更新

| 线路 | WebView 来源与更新站点 | API 与 WebSocket 主机 |
| --- | --- | --- |
| 中国大陆 | https://play.idaoyou.cn （EdgeOne） | api.idaoyou.cn |
| 海外 | https://client.daoyou.org （Cloudflare Pages） | api.daoyou.org |

[MainActivity](app/src/main/java/org/daoyou/game/MainActivity.java) 在第一次启动时按移动网络国家码选择，取不到时使用系统地区。CN 或未知地区走国内，其他地区走海外。结果保存到应用私有偏好，旅行、VPN 或切换网络不会更改登录来源。此方式不判断出口 IP 或测速，可能误判，当前没有手动切换入口。更换来源会影响 Cookie 和本地存储。两站须在相应 API 的 CORS、认证和 WebSocket 来源白名单内。头像仍共用 img.idaoyou.cn。

### 首次配置

1. 在仓库外生成一套专用 P-256 签名密钥并离线备份。只执行一次，两站与 APK 使用同一公钥。与 APK 签名密钥分开保管。

```sh
umask 077
keydir="$HOME/.config/daoyou-ota"
mkdir -p "$HOME/.config"
mkdir "$keydir" && openssl genpkey -algorithm EC \
  -pkeyopt ec_paramgen_curve:prime256v1 -pkeyopt ec_param_enc:named_curve \
  -out "$keydir/signing.pem"
export VITE_ANDROID_OTA_PUBLIC_KEY="$(openssl pkey -in "$keydir/signing.pem" -pubout -outform DER | openssl base64 -A)"
printf '%s' "$VITE_ANDROID_OTA_PUBLIC_KEY" > "$keydir/public.b64"
```

2. 在两个站点受信任的生产构建环境设置以下变量。禁止把签名密钥提供给外部 PR 和不受信任的预览构建。不要写入仓库或构建日志。

| 变量 | 内容 |
| --- | --- |
| `VITE_ANDROID_OTA_PUBLIC_KEY` | 上面打印的单行 Base64 SPKI 公钥，APK 构建时也需要 |
| `ANDROID_OTA_PRIVATE_KEY` | PKCS#8 私钥。EdgeOne 使用去掉 PEM 首尾标记和换行的单行 Base64 正文，Cloudflare 使用加密变量。也支持完整 PEM 和字面量 `\n`。仅限生产环境，不加 VITE 前缀 |

3. 在带公钥的终端运行 `pnpm run android:sync`，按上文构建并签名。旧包及未设置公钥的 APK 需要覆盖升级一次。插件、权限、签名公钥或原生配置变更时递增 [versionCode 和 versionName](app/build.gradle) 并重新发行 APK。

### 自动发布

保留两个网站原有的 `deploy/client` 分支部署，构建命令均为 `pnpm run build:client`，输出 `apps/web/dist`。两站沿用各自 Web 版的 `VITE_API_BASE_URL`。两个密钥均未配置时只构建普通网站，缺少其中一个会中止发布。APK 和 API 服务器无需接触私钥。

- [Vite 插件](../web/plugins/android-ota.ts) 在同一次应用构建的 `writeBundle` 钩子中读取最终文件并签名。脚本、样式、字体和图片直接使用网站路径。为避免托管平台重定向或改写 HTML，入口文件额外按原始字节写入 `android/files/<sha256>.bin`。清单不含 Service Worker、站点托管规则和更新目录本身。
- Turbo 仅向 Web 构建任务透传签名密钥和可选版本号，关闭该任务缓存以免重用旧清单，依赖库继续使用缓存。单独运行 `pnpm run android:sync` 时只需公钥，不运行网站签名插件。
- 两站分别生成 `/android/manifest.json`，包含 ES256 签名的 JWS。使用部署合并提交的 Git 时间戳（秒）作为 revision，要求单调递增。构建环境无法读取 Git 时，需由发布流程向两站传入同一个递增正整数 `ANDROID_OTA_REVISION`。同秒发布应使用更新的提交时间。部署后分别检查清单返回 JSON、禁用缓存，关闭资源内容改写，确保 CDN 不会返回旧字节。
- 本地使用独立测试密钥，在已导出测试公钥的终端执行 `ANDROID_OTA_PRIVATE_KEY="$(cat "$keydir/signing.pem")" pnpm run build:client` 可检查产物及签名文件数。该命令不会上传文件。

### 激活与回滚

首次启动需要联网。启动器确认自身就绪后，下载并验证本站清单，按文件下载完整资源，自动切换至游戏。下载失败可手动重试。下载中途退出后，启动器会取消同一版本遗留的原生任务，复用 Capgo 已校验的文件缓存，不保证单个文件断点续传。新 APK 必须兼容当前线上资源。先确认两站已提供 v3 清单，再分发新版 APK。

[客户端](../web/src/lib/androidUpdates.ts) 在根路由成功挂载后，以原生 HTTP 请求本站清单，避开 WebView 对同源请求的本地拦截。验签后检查应用 ID、最低构建号及 revision。Capgo 复用 APK 内置文件和已缓存文件，下载缺失内容并验证 SHA-256。下载完成后下次联网启动 WebView 时切换，切后台再回来不会强制刷新。下载失败保留当前版本，下次启动重试。遇到站点发布中途文件切换，校验不通过也会放弃本次更新。

Capgo 的资源版本为 `<versionName>+ota.<revision>.<清单 SHA-256>`。版本前缀取自设备已安装 APK 的 versionName，以满足 Capgo 的版本检查。更新顺序只看签名清单中的 revision。

从 APK 1.2.1（versionCode 4）开始，启动器和游戏统一读取格式 3 的签名清单。Vite 插件中的 `minNativeBuild` 初始值为 4，仅在游戏依赖新增原生能力时提高，不跟随 APK 版本自动递增。提高门槛前先分发可用的新 APK，并提醒旧版玩家升级。

新包 20 秒内未成功挂载根路由时，Capgo 自动回到上一个可用游戏包或 APK 内置启动器，删除失败包。已尝试的 revision 不会自动重复安装。首次激活失败时，启动器允许玩家手动重试同一版本。首屏成功后的业务异常无法自动识别。使用 `adb logcat -s CapgoUpdater` 检查切换与回滚。

紧急暂停可临时下线两站清单并刷新缓存，已下载的包仍可能激活。回退时将已验证的前端内容作为同一原生版本上的新合并提交发布，确保 revision 更高。直接切回旧站点部署无法让已升级客户端降级。

### APK 更新提醒

官网构建时从 `public/download/daoyou.apk` 生成 `/download/version.json`，版本名、构建号和 SHA-256 均取自实际安装包。更新说明可在官网 `src/pages/download/version.json.ts` 中按构建号填写。国内使用 `idaoyou.cn`，海外使用 `daoyou.org`。下载始终由系统浏览器打开对应官网的固定 APK 地址。客户端不代替系统安装，也不校验浏览器保存的文件。

- 非强制更新按构建号比较，同一新版每 7 天最多主动提示一次。「设置 → 游戏设置 → 安卓客户端」可随时手动检查。
- 只有签名 OTA 清单的 `minNativeBuild` 可以要求强制更新。已确认的强制更新在重新启动时仍会验签并生效，官网检查失败不会解除限制。解除时发布更高 revision 的兼容清单。
- 首次切换时，先准备好正式签名的 1.2.1 APK，协调两站游戏清单与官网 APK 的上线时间，验证两条线路。1.2.0 无法解析格式 3 的清单，需从官网手动下载新版覆盖安装。此后提高门槛前先确认两条线路均可下载符合要求的安装包。
