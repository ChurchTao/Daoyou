import { Capacitor, SystemBars } from '@capacitor/core';
import { ScreenOrientation as NativeOrientation } from '@capacitor/screen-orientation';
import { browserDevice } from './browserDevice';

const nativeAndroid = Capacitor.getPlatform() === 'android';
const packagedAndroid = nativeAndroid && import.meta.env.PROD;

const globalSite = location.hostname === 'client.daoyou.org';
const downloads = globalSite
  ? 'https://daoyou.org/download/'
  : 'https://idaoyou.cn/download/';
export const apkUrl = downloads + 'daoyou.apk';

export const platformCapabilities = {
  androidApi: packagedAndroid
    ? globalSite
      ? 'https://api.daoyou.org'
      : 'https://api.idaoyou.cn'
    : undefined,
  androidDownloadUrl: nativeAndroid ? undefined : apkUrl,
  apkVersionUrl: packagedAndroid ? downloads + 'version.json' : undefined,
  pwa: !nativeAndroid,
  // The external browser's OAuth session cannot be resumed in the app yet.
  githubAuth: !nativeAndroid,
} as const;

export async function initializePlatform() {
  if (!nativeAndroid) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });
  await App.addListener('resume', () => void SystemBars.hide());
}

export const standaloneDisplay = window.matchMedia(
  '(display-mode: standalone)',
);
const fullscreenDisplay = window.matchMedia('(display-mode: fullscreen)');

export function observeDisplayMode(update: () => void) {
  standaloneDisplay.addEventListener('change', update);
  fullscreenDisplay.addEventListener('change', update);
  return () => {
    standaloneDisplay.removeEventListener('change', update);
    fullscreenDisplay.removeEventListener('change', update);
  };
}

export function isStandalone() {
  return (
    nativeAndroid ||
    standaloneDisplay.matches ||
    fullscreenDisplay.matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

export async function lockLandscape() {
  if (nativeAndroid) {
    await NativeOrientation.lock({ orientation: 'landscape' });
  } else {
    const orientation = screen.orientation as LockableOrientation | undefined;
    if (!orientation?.lock) return false;
    await orientation.lock('landscape');
  }
  return true;
}

export async function unlockOrientation() {
  if (nativeAndroid) await NativeOrientation.unlock();
  else screen.orientation?.unlock();
}

export const iosDevice = browserDevice.then(
  ({ vendor, type }) =>
    vendor === 'Apple' && (type === 'mobile' || type === 'tablet'),
);

export function installPlatform(ios: boolean) {
  if (ios) return 'ios';
  return /Android/i.test(navigator.userAgent) ? 'android' : 'desktop';
}

export function isEmbeddedBrowser() {
  return /MicroMessenger|QQ\/|Weibo|aweme|DingTalk|AlipayClient|BytedanceWebview/i.test(
    navigator.userAgent,
  );
}

export function prefersLongPressSave() {
  // iPadOS may report a desktop Mac, even with a trackpad attached.
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    window.matchMedia('(pointer: coarse) and (hover: none)').matches
  );
}

let readyReported = false;

export function startPlatform(render: () => void) {
  if (!packagedAndroid) return render();
  void import('./androidUpdates')
    .then((module) => module.activatePendingUpdate())
    .catch((error) => {
      console.warn('Android update activation failed', error);
      return false;
    })
    .then((reloading) => {
      if (!reloading) render();
    });
}

export function checkForApkUpdate() {
  return import('./androidUpdates').then((module) => module.checkApkUpdate());
}

export function reportPlatformReady() {
  if (!nativeAndroid || readyReported) return;
  readyReported = true;
  void import('./androidUpdates')
    .then((module) => module.onAndroidReady(packagedAndroid))
    .catch((error) => console.warn('Android update check failed', error));
}
