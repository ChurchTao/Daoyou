import { App, type AppInfo } from '@capacitor/app';
import { CapacitorHttp } from '@capacitor/core';
import {
  CapacitorUpdater as updater,
  type BundleInfo,
} from '@capgo/capacitor-updater';
import {
  androidAssetPath,
  androidBundleVersion,
  compatibleAndroidUpdate,
  manifestPath,
  verifyAndroidRelease,
} from '@daoyou/contracts/android-updates';
import { z } from 'zod';
import { getApkUpdate, setApkUpdate } from './apkUpdateStore';
import { platformCapabilities } from './platform';

const requiredKey = 'daoyou.android.required';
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

async function readRelease(token: string, app: AppInfo) {
  const release = await verifyAndroidRelease(token, publicKey);
  return {
    ...release,
    version: androidBundleVersion(
      app.version,
      release.revision,
      release.digest,
    ),
  };
}

async function candidate(token: string, app: AppInfo) {
  const release = await readRelease(token, app);
  const attempted = lastAttempt(app);
  return compatibleAndroidUpdate(release, app, attempted) ? release : null;
}

// Only the bootstrap path may reload. A completed download never interrupts play.
export async function activatePendingUpdate() {
  // Route startup requires a session request. Keep the pending package while offline.
  if (!publicKey) return false;
  const required = localStorage.getItem(requiredKey);
  if (required) {
    const app = await App.getInfo();
    if (applyPolicy(app, await readRelease(required, app), required))
      return false;
  }
  if (!navigator.onLine) return false;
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

type Release = Awaited<ReturnType<typeof readRelease>>;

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

const apkMetadata = z.object({
  versionCode: z.int().positive(),
  versionName: z.string().regex(/^\d+\.\d+\.\d+$/),
  releaseNotes: z.array(z.string().max(200)).max(10),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

async function fetchApk(url: string) {
  const response = await CapacitorHttp.get({
    url,
    connectTimeout: 5000,
    readTimeout: 8000,
    disableRedirects: true,
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (response.status !== 200) throw new Error('APK metadata unavailable');
  return apkMetadata.parse(response.data);
}

let policyRevision = 0;

// Only a verified OTA policy can block play. Keep it across offline restarts.
function applyPolicy(app: AppInfo, release: Release, token: string) {
  if (
    release.appId !== app.id ||
    release.revision < Math.max(policyRevision, lastAttempt(app))
  ) {
    throw new Error('Unrelated or stale Android release');
  }
  policyRevision = release.revision;
  const required = Number(app.build) < release.minNativeBuild;
  setApkUpdate({ current: app.version, required });
  if (required) {
    localStorage.removeItem(pendingKey);
    localStorage.setItem(requiredKey, token);
  } else {
    localStorage.removeItem(requiredKey);
  }
  return required;
}

async function checkPolicy(app: AppInfo, manual: boolean) {
  const token = await fetchToken();
  const release = await readRelease(token, app);
  if (applyPolicy(app, release, token)) return release.minNativeBuild;
  if (!manual && compatibleAndroidUpdate(release, app, lastAttempt(app))) {
    void prepare(release)
      .then(() => {
        if (!getApkUpdate().required) localStorage.setItem(pendingKey, token);
      })
      .catch((error) => console.warn('Android update download failed', error));
  }
  return release.minNativeBuild;
}

export async function checkApkUpdate(manual = true) {
  const url = platformCapabilities.apkVersionUrl;
  if (!url || getApkUpdate().checking) return;
  setApkUpdate({ checking: true, message: undefined });
  try {
    const app = await App.getInfo();
    setApkUpdate({ current: app.version });
    const [policy, website] = await Promise.allSettled([
      checkPolicy(app, manual),
      fetchApk(url),
    ]);
    if (policy.status === 'rejected') {
      console.warn('Android update policy unavailable', policy.reason);
      if (getApkUpdate().required) throw policy.reason;
    }
    if (website.status === 'rejected') throw website.reason;
    const latest = website.value;
    if (policy.status === 'fulfilled' && latest.versionCode < policy.value) {
      throw new Error('APK deployment is behind the signed minimum');
    }
    if (getApkUpdate().required) {
      setApkUpdate({ latest, prompt: false });
      return;
    }
    if (latest.versionCode <= Number(app.build)) {
      setApkUpdate({
        latest: undefined,
        message: manual ? '已是最新版本' : undefined,
      });
      return;
    }
    const key = 'daoyou.android.reminded.' + latest.versionCode;
    const prompt =
      manual || Date.now() - Number(localStorage.getItem(key)) >= 7 * 86400000;
    setApkUpdate({ latest, prompt });
    if (prompt) localStorage.setItem(key, String(Date.now()));
  } catch (error) {
    console.warn('APK update check failed', error);
    setApkUpdate({ message: '检查更新失败，请稍后重试。' });
  } finally {
    setApkUpdate({ checking: false });
  }
}

export async function onAndroidReady(checkForUpdates: boolean) {
  await updater.notifyAppReady();
  if (checkForUpdates) await checkApkUpdate(false);
}

// The built-in launcher has no playable fallback. Only an explicit retry can
// reinstall a failed revision. Never accept a downgrade or an unsupported APK.
export async function installAndroidGame(
  retry: boolean,
  progress: (percent: number) => void,
) {
  await updater.notifyAppReady();
  const app = await App.getInfo();
  const release = await readRelease(await fetchToken(), app);
  const attempted = lastAttempt(app);
  if (!compatibleAndroidUpdate(release, app, attempted)) {
    if (!compatibleAndroidUpdate(release, app, 0)) return 'incompatible';
    if (!retry || release.revision !== attempted) return 'rolledBack';
  }

  progress(0);
  const listener = await updater.addListener('updaterEvent', (event) => {
    if (
      event.type === 'download' &&
      event.data.bundle.version === release.version
    ) {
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
