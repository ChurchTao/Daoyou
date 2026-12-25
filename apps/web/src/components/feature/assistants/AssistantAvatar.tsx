import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import type { Companion } from './AssistantRoster';

// 仅区分占位图，不代表人物设定。
export function AssistantAvatar({
  person,
  large = false,
}: {
  person: Companion;
  large?: boolean;
}) {
  const alternate = person.id.charCodeAt(person.id.length - 1) % 2 === 0;
  return (
    <GameIcon
      value={
        alternate
          ? 'icon:cultivator-female-avatar'
          : 'icon:cultivator-male-avatar'
      }
      className={cn(large ? 'size-24 sm:size-32' : 'size-12')}
    />
  );
}
