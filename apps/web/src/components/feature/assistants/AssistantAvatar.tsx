import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import type { Companion } from './AssistantRoster';

export function AssistantAvatar({
  person,
  large = false,
}: {
  person: Companion;
  large?: boolean;
}) {
  return (
    <GameIcon
      value={person.avatarIcon}
      className={cn(large ? 'size-24 sm:size-32' : 'size-12')}
    />
  );
}
