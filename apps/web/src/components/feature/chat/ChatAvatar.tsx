import { Avatar } from '@app/components/design-system/avatar';
import type { CultivatorPortraitRef } from '@daoyou/contracts/player/avatar';
import { CultivatorAvatar } from '../cultivator/CultivatorAvatar';

export function ChatAvatar({
  name,
  portrait,
  className,
}: {
  name: string;
  portrait?: CultivatorPortraitRef;
  className?: string;
}) {
  return (
    <Avatar.Root aria-hidden="true" className={className}>
      {portrait ? (
        <CultivatorAvatar {...portrait} name={name} size="96" lazy decorative />
      ) : (
        <Avatar.Fallback>{Array.from(name)[0]}</Avatar.Fallback>
      )}
    </Avatar.Root>
  );
}
