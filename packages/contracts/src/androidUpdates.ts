import { compactVerify, importSPKI } from 'jose';
import { z } from 'zod';

// WebView WebCrypto requires a named P-256 curve, not explicit EC parameters.
export const androidPublicKey = z
  .base64()
  .length(124)
  .startsWith('MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE');

export const androidRelease = z.strictObject({
  format: z.literal(2),
  appId: z.literal('org.daoyou.game'),
  build: z.string().regex(/^[1-9]\d{0,9}$/),
  nativeVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  revision: z.int().positive().max(2147483647),
  files: z
    .array(
      z.strictObject({
        path: z
          .string()
          .min(1)
          .max(512)
          .refine(
            (path) =>
              !path.endsWith('.br') &&
              path
                .split('/')
                .every(
                  (part) =>
                    !!part && !part.startsWith('.') && !part.includes('\\'),
                ),
          ),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        shared: z.boolean(),
      }),
    )
    .min(1)
    .max(10000)
    .refine((files) => {
      const paths = new Set(files.map((file) => file.path));
      return paths.has('index.html') && paths.size === files.length;
    }),
});

export type AndroidRelease = z.infer<typeof androidRelease>;

export const manifestPath = 'android/manifest.json';

export function androidAssetPath(file: AndroidRelease['files'][number]) {
  return file.shared
    ? file.path.split('/').map(encodeURIComponent).join('/') +
        '?v=' +
        file.sha256
    : 'android/files/' + file.sha256 + '.bin';
}

// Capgo compares only the numeric core against the native version. The signed
// revision orders updates; the digest distinguishes different file sets.
export function androidBundleVersion(
  release: Pick<AndroidRelease, 'nativeVersion' | 'revision'>,
  digest: string,
) {
  return `${release.nativeVersion}+ota.${release.revision}.${digest}`;
}

export async function verifyAndroidRelease(token: string, publicKey: string) {
  if (typeof token !== 'string' || token.length > 4 * 1024 * 1024)
    throw new Error('Invalid Android release');
  androidPublicKey.parse(publicKey);
  const key = await importSPKI(
    `-----BEGIN PUBLIC KEY-----\n${publicKey}\n-----END PUBLIC KEY-----`,
    'ES256',
  );
  const { payload } = await compactVerify(token, key, {
    algorithms: ['ES256'],
  });
  const release = androidRelease.parse(
    JSON.parse(new TextDecoder().decode(payload)),
  );
  // Capgo leaves the bundle checksum empty in manifest mode. Bind the native
  // version to the signed payload, including every file hash.
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(payload));
  const id = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return {
    ...release,
    version: androidBundleVersion(release, id),
  };
}

export function compatibleAndroidUpdate(
  release: AndroidRelease,
  app: { id: string; build: string; version: string },
  lastAttempt: number,
) {
  return (
    release.appId === app.id &&
    release.build === app.build &&
    release.nativeVersion === app.version &&
    release.revision > lastAttempt
  );
}
