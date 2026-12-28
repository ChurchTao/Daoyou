import { ZoomableAvatar } from '@app/components/feature/character-card/ZoomableAvatar';
import { GameIcon } from '@app/components/ui/GameIcon';
import type { Companion } from './AssistantRoster';

export function AssistantAvatar({
  person,
  large = false,
}: {
  person: Companion;
  large?: boolean;
}) {
  if (!large) return <GameIcon value={person.avatarIcon} className="size-12" />;
  return (
    <ZoomableAvatar
      name={person.name}
      closeLabel="返回详情"
      className="size-24 sm:size-32"
      thumbnail={<GameIcon value={person.avatarIcon} className="size-full" />}
    >
      <GameIcon
        value={`${person.avatarIcon}-large`}
        purpose="artwork"
        label={`${person.name}的墨像`}
        className="mx-auto flex aspect-square h-auto w-full max-w-96"
      />
    </ZoomableAvatar>
  );
}
