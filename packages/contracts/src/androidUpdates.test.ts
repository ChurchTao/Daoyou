import { describe, expect, it } from 'vitest';
import {
  androidBundleVersion,
  androidRelease,
  compatibleAndroidUpdate,
} from './androidUpdates.js';

const app = { id: 'org.daoyou.game', build: '3', version: '1.2.0' };
const release = androidRelease.parse({
  format: 2,
  appId: app.id,
  build: app.build,
  nativeVersion: app.version,
  revision: 7,
  files: [{ path: 'index.html', sha256: 'a'.repeat(64), shared: false }],
});

describe('Android OTA', () => {
  it('keeps the native version floor independent of versionCode', () => {
    const update = { ...release, build: '3', nativeVersion: '10.2.17' };
    const digest = 'b'.repeat(64);
    expect(androidBundleVersion(update, digest)).toBe(
      `10.2.17+ota.7.${digest}`,
    );
    expect(androidBundleVersion({ ...update, revision: 8 }, digest)).toBe(
      `10.2.17+ota.8.${digest}`,
    );
    expect(androidBundleVersion(update, 'c'.repeat(64))).not.toBe(
      androidBundleVersion(update, digest),
    );
  });
  it('only upgrades the matching native application', () => {
    expect(compatibleAndroidUpdate(release, app, 6)).toBe(true);
    for (const change of [
      { id: app.id + '.local' },
      { build: '4' },
      { version: '1.3.0' },
    ]) {
      expect(compatibleAndroidUpdate(release, { ...app, ...change }, 6)).toBe(
        false,
      );
    }
  });
  it('rejects replay after a failed activation or a rollback', () => {
    expect(compatibleAndroidUpdate(release, app, 7)).toBe(false);
    expect(compatibleAndroidUpdate(release, app, 8)).toBe(false);
  });
  it.each([
    { files: [] },
    { files: [...release.files, ...release.files] },
    { files: [...release.files, { ...release.files[0], path: 'a/../x' }] },
    { files: [{ ...release.files[0], sha256: 'invalid' }] },
    { files: [{ ...release.files[0], path: 'no-entry.js' }] },
    { revision: 0 },
    { format: 1 },
  ])('rejects invalid metadata %j', (change) => {
    expect(androidRelease.safeParse({ ...release, ...change }).success).toBe(
      false,
    );
  });
});
