import { clientEnv } from '@app/lib/env';
import type { AvatarSize } from '@daoyou/contracts/player/avatar';

export function avatarSource(id: string | null | undefined, size: AvatarSize) {
  const { avatarImageOrigin } = clientEnv;
  return id && avatarImageOrigin
    ? `${avatarImageOrigin}/avatars/${encodeURIComponent(id)}/${size}.webp`
    : undefined;
}
