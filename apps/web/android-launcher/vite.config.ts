import { androidPublicKey } from '@daoyou/contracts/android-updates';
import { createPublicKey } from 'node:crypto';
import { defineConfig } from 'vite';

// Reject unusable APKs before Capacitor copies the launcher into native assets.
const key = androidPublicKey.parse(process.env.VITE_ANDROID_OTA_PUBLIC_KEY);
createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });

export default defineConfig({
  envDir: false,
  publicDir: false,
});
