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

function lastAttempt(app: AppInfo) {
  return Number(localStorage.getItem(attemptKey(app)));
}

async function candidate(token: string, app: AppInfo) {
  const release = await verifyAndroidRelease(token, publicKey);
  const attempted = lastAttempt(app);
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

  await activate(app, release.revision, bundle);
  return true;
}

async function activate(app: AppInfo, revision: number, bundle: BundleInfo) {
  // Persist before reloading so even a bundle whose JS never starts cannot loop.
  localStorage.setItem(attemptKey(app), String(revision));
  await updater.set({ id: bundle.id });
}

const manifestUrl = new URL('/' + manifestPath, location.origin).href;

async function fetchToken() {
  // WebView fetch on this origin resolves APK files. Use native HTTP for the site.
  const response = await CapacitorHttp.get({
    url: manifestUrl,
    connectTimeout: 8000,
    readTimeout: 10000,
    disableRedirects: true,
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (response.status !== 200 || !response.data?.token) {
    throw new Error('Android manifest unavailable');
  }
  return response.data.token as string;
}

type Release = Awaited<ReturnType<typeof verifyAndroidRelease>>;

async function prepare(release: Release) {
  // Android can resume a worker after process death without its JS listener.
  // Cancel that orphan before retrying from Capgo's verified file cache.
  const { bundles } = await updater.list({ raw: true });
  const pending = bundles.find((item) => matches(item, release));
  if (pending) return pending;
  for (const item of bundles) {
    if (item.version === release.version && item.status === 'downloading') {
      await updater.delete({ id: item.id });
    }
  }

  const bundle = await updater.download({
    url: manifestUrl,
    version: release.version,
    manifest: release.files.map((file) => ({
      file_name: file.path,
      file_hash: file.sha256,
      download_url: location.origin + '/' + androidAssetPath(file),
    })),
  });
  if (!matches(bundle, release)) throw new Error('Bundle not ready');
  return bundle;
}

export async function onAndroidReady(checkForUpdates: boolean) {
  await updater.notifyAppReady();
  if (!checkForUpdates || !publicKey) return;
  const app = await App.getInfo();
  const token = await fetchToken();
  const release = await candidate(token, app);
  if (!release) return;
  await prepare(release);
  localStorage.setItem(pendingKey, token);
}

// The built-in launcher has no playable fallback. Only an explicit retry can
// reinstall a failed revision. Never accept a downgrade or another native build.
export async function installAndroidGame(
  retry: boolean,
  progress: (percent: number) => void,
) {
  await updater.notifyAppReady();
  const app = await App.getInfo();
  const release = await verifyAndroidRelease(await fetchToken(), publicKey);
  const attempted = lastAttempt(app);
  if (!compatibleAndroidUpdate(release, app, attempted)) {
    if (!compatibleAndroidUpdate(release, app, 0)) return 'incompatible';
    if (!retry || release.revision !== attempted) return 'rolledBack';
  }

  progress(0);
  const listener = await updater.addListener('updaterEvent', (event) => {
    if (event.type === 'download' && event.data.bundle.version === release.version) {
      progress(event.data.percent);
    }
  });
  let bundle: BundleInfo;
  try {
    bundle = await prepare(release);
  } finally {
    await listener.remove();
  }
  progress(100);
  localStorage.removeItem(pendingKey);
  await activate(app, release.revision, bundle);
}
