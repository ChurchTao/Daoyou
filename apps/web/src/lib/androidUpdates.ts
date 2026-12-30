import { App, type AppInfo } from '@capacitor/app';
import { CapacitorHttp } from '@capacitor/core';
import {
  CapacitorUpdater as updater,
  type BundleInfo,
} from '@capgo/capacitor-updater';
import {
  androidAssetPath,
  compatibleAndroidUpdate,
  manifestPath,
  verifyAndroidRelease,
} from '@daoyou/contracts/android-updates';

const publicKey = import.meta.env.VITE_ANDROID_OTA_PUBLIC_KEY;
const pendingKey = 'daoyou.android.pending';

function attemptKey(app: AppInfo) {
  return `daoyou.android.attempt.${app.build}`;
}

function matches(bundle: BundleInfo, release: { version: string }) {
  return bundle.status === 'pending' && bundle.version === release.version;
}

async function candidate(token: string, app: AppInfo) {
  const release = await verifyAndroidRelease(token, publicKey);
  const attempted = Number(localStorage.getItem(attemptKey(app)));
  return compatibleAndroidUpdate(release, app, attempted) ? release : null;
}

// Only the bootstrap path may reload. A completed download never interrupts play.
export async function activatePendingUpdate() {
  // Route startup requires a session request. Keep the pending package while offline.
  if (!publicKey || !navigator.onLine) return false;
  const token = localStorage.getItem(pendingKey);
  if (!token) return false;
  localStorage.removeItem(pendingKey);
  const app = await App.getInfo();
  const release = await candidate(token, app);
  if (!release) return false;
  const { bundles } = await updater.list();
  const bundle = bundles.find((item) => matches(item, release));
  if (!bundle) return false;

  // Persist before reloading so even a bundle whose JS never starts cannot loop.
  localStorage.setItem(attemptKey(app), String(release.revision));
  await updater.set({ id: bundle.id });
  return true;
}

export async function onAndroidReady(checkForUpdates: boolean) {
  await updater.notifyAppReady();
  if (!checkForUpdates || !publicKey) return;
  const app = await App.getInfo();
  // WebView fetch on this origin resolves APK files. Use native HTTP for the site.
  const url = new URL('/' + manifestPath, location.origin).href;
  const response = await CapacitorHttp.get({
    url,
    connectTimeout: 8000,
    readTimeout: 10000,
    disableRedirects: true,
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (response.status !== 200) return;
  const token = response.data?.token;
  if (!token) return;
  const release = await candidate(token, app);
  if (!release) return;
  const { bundles } = await updater.list();
  // An interrupted WebView can leave a verified native download without a JS marker.
  const bundle =
    bundles.find((item) => matches(item, release)) ??
    (await updater.download({
      url,
      version: release.version,
      manifest: release.files.map((file) => ({
        file_name: file.path,
        file_hash: file.sha256,
        download_url: location.origin + '/' + androidAssetPath(file),
      })),
    }));
  if (matches(bundle, release)) localStorage.setItem(pendingKey, token);
}
