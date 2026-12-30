import { Capacitor, SystemBars } from '@capacitor/core';
import { ScreenOrientation as NativeOrientation } from '@capacitor/screen-orientation';
import { browserDevice } from './browserDevice';

const nativeAndroid = Capacitor.getPlatform() === 'android';

export const platformCapabilities = {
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

export function isStandalone() {
  return (
    nativeAndroid ||
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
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
