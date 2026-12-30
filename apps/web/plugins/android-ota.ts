import {
  androidAssetPath,
  androidPublicKey,
  androidRelease,
  manifestPath,
  verifyAndroidRelease,
} from '@daoyou/contracts/android-updates';
import { CompactSign, importPKCS8 } from 'jose';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { Plugin } from 'vite';

export function androidOtaPlugin(): Plugin {
  return {
    name: 'android-ota',
    apply: 'build',
    async writeBundle({ dir }) {
      const publicKey = process.env.VITE_ANDROID_OTA_PUBLIC_KEY;
      const privateKey = process.env.ANDROID_OTA_PRIVATE_KEY?.trim();
      if (!publicKey && !privateKey) return;
      androidPublicKey.parse(publicKey);
      // Local APK assembly embeds the verification key without access to signing credentials.
      if (!privateKey && process.env.ANDROID_APK_BUILD === '1') return;
      if (!publicKey || !privateKey || !dir)
        throw new Error(
          'Android OTA requires both signing keys and a build directory',
        );

      const revision = Number(
        process.env.ANDROID_OTA_REVISION ??
          execFileSync('git', ['log', '-1', '--format=%ct'], {
            encoding: 'utf8',
          }),
      );
      const gradle = readFileSync(
        new URL('../../android/app/build.gradle', import.meta.url),
        'utf8',
      );
      const files = [];
      // Read final bytes, including public/ files that aren't in the Rollup bundle.
      for (const entry of readdirSync(dir, {
        recursive: true,
        withFileTypes: true,
      })) {
        if (!entry.isFile()) continue;
        const source = join(entry.parentPath, entry.name);
        const path = relative(dir, source).replaceAll('\\', '/');
        if (
          path.split('/').some((part) => part.startsWith('.')) ||
          path.startsWith('android/') ||
          ['_headers', '_redirects', '404.html', 'sw.js'].includes(path)
        )
          continue;
        const data = readFileSync(source);
        const file = {
          path,
          sha256: createHash('sha256').update(data).digest('hex'),
          shared: path !== 'index.html',
        };
        if (!file.shared) {
          // Pages canonicalizes index.html. Preserve exact signed bytes at a binary URL.
          const target = join(dir, androidAssetPath(file));
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, data);
        }
        files.push(file);
      }
      const release = androidRelease.parse({
        format: 2,
        appId: gradle.match(/applicationId "([^"]+)"/)?.[1],
        build: gradle.match(/versionCode (\d+)/)?.[1],
        nativeVersion: gradle.match(/versionName "([^"]+)"/)?.[1],
        revision,
        files: files.sort((a, b) => a.path.localeCompare(b.path, 'en')),
      });
      // EdgeOne rejects spaces in PEM headers. Accept the PKCS#8 body alone.
      const pem = privateKey.startsWith('-----BEGIN PRIVATE KEY-----')
        ? privateKey.replaceAll('\\n', '\n')
        : `-----BEGIN PRIVATE KEY-----\n${privateKey}\n-----END PRIVATE KEY-----`;
      const key = await importPKCS8(pem, 'ES256');
      const token = await new CompactSign(Buffer.from(JSON.stringify(release)))
        .setProtectedHeader({ alg: 'ES256' })
        .sign(key);
      await verifyAndroidRelease(token, publicKey);
      writeFileSync(join(dir, manifestPath), JSON.stringify({ token }));
      this.info(`Signed Android revision ${revision} (${files.length} files)`);
    },
  };
}
