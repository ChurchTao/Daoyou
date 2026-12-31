import { describe, expect, it } from 'vitest';
import {
  androidBundleVersion,
  androidRelease,
  compatibleAndroidUpdate,
} from './androidUpdates.js';

const app = { id: 'org.daoyou.game', build: '4', version: '1.2.1' };
const release = androidRelease.parse({
  format: 3,
  appId: app.id,
  minNativeBuild: 4,
  revision: 7,
  files: [{ path: 'index.html', sha256: 'a'.repeat(64), shared: false }],
});

describe('Android OTA', () => {
  it('keeps the native version floor independent of versionCode', () => {
    const digest = 'b'.repeat(64);
    expect(androidBundleVersion('10.2.17', release.revision, digest)).toBe(
      `10.2.17+ota.7.${digest}`,
    );
    expect(androidBundleVersion(app.version, 8, digest)).not.toBe(
      androidBundleVersion(app.version, 7, digest),
    );
    expect(androidBundleVersion(app.version, 7, 'c'.repeat(64))).not.toBe(
      androidBundleVersion(app.version, 7, digest),
    );
  });
  it('accepts the minimum and newer builds of the same application', () => {
    expect(compatibleAndroidUpdate(release, app, 6)).toBe(true);
    const newer = { ...app, build: '10', version: '1.3.0' };
    expect(compatibleAndroidUpdate(release, newer, 6)).toBe(true);
    expect(
      compatibleAndroidUpdate({ ...release, minNativeBuild: 5 }, app, 6),
    ).toBe(false);
    for (const change of [
      { id: app.id + '.local' },
      { build: '3' },
      { build: '3a' },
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
    { format: 2 },
    { minNativeBuild: 0 },
    { minNativeBuild: 3.5 },
    { minNativeBuild: '3' },
  ])('rejects invalid metadata %j', (change) => {
    expect(androidRelease.safeParse({ ...release, ...change }).success).toBe(
      false,
    );
  });
});
