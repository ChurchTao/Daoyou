import { platformCapabilities } from './platform';
const clientImportMetaEnv = import.meta.env as Record<
  string,
  string | undefined
>;

function getOptionalEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const value = clientImportMetaEnv[name];
    if (value) {
      return value;
    }
  }

  return undefined;
}

export const clientEnv = {
  shareCultivator: getOptionalEnv('VITE_SHARE_CULTIVATOR') === 'on',
  shareBeast: getOptionalEnv('VITE_SHARE_BEAST') === 'on',
  umamiScript: getOptionalEnv('VITE_UMAMI_SCRIPT_URL')?.trim(),
  umamiWebsiteId: getOptionalEnv('VITE_UMAMI_WEBSITE_ID')?.trim(),
  apiBaseUrl:
    platformCapabilities.androidApi ??
    getOptionalEnv('VITE_API_BASE_URL')?.replace(/\/+$/, ''),
  shareSiteUrl: getOptionalEnv('VITE_SHARE_SITE_URL')
    ?.trim()
    .replace(/\/+$/, ''),
  avatarImageOrigin: getOptionalEnv('VITE_AVATAR_IMAGE_ORIGIN')
    ?.trim()
    .replace(/\/+$/, ''),
};
