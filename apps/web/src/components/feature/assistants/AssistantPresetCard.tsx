import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { CultivatorAvatar } from '@app/components/feature/cultivator/CultivatorAvatar';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type { AssistantDirectory } from '@daoyou/contracts/assistants';
import { resolveAssistantSlots } from '@daoyou/game-rules/assistants/recommend';
import { Fragment, type ReactNode } from 'react';

export function AssistantPresetCard({
  directory,
  index,
  renameButton,
  onConfigure,
  onEdit,
  disabled,
  onSelect,
  onRemove,
}: {
  directory: AssistantDirectory;
  index: number;
  renameButton?: ReactNode;
  onEdit?: () => void;
  onConfigure?: () => void;
  disabled: boolean;
  onSelect: (active: number | null) => void;
  onRemove?: (slot: number) => void;
}) {
  const { book } = directory;
  const selected = book.active === index;
  const preset = book.presets[index];
  const seats = (
    <AssistantSeats
      directory={directory}
      index={index}
      disabled={disabled}
      onConfigure={onConfigure}
      onRemove={selected ? onRemove : undefined}
    />
  );
  return (
    <div
      className={cn(
        'relative border p-2 sm:px-4',
        selected
          ? 'border-crimson bg-crimson/5'
          : 'border-ink/20 hover:border-ink/40',
        renameButton && 'sm:px-2',
      )}
    >
      <div className={cn('flex items-center', renameButton && '-my-2')}>
        <ChoiceButton
          pressed={selected}
          disabled={disabled}
          onPressedChange={(pressed) => onSelect(pressed ? index : null)}
          className="text-ink min-h-0 min-w-0 truncate border-0 p-0 font-semibold after:absolute after:inset-0 data-pressed:bg-transparent"
        >
          {preset.name}
        </ChoiceButton>
        {renameButton}
        <span
          aria-hidden
          className={cn(
            'text-paper ml-auto flex size-5 shrink-0 items-center justify-center rounded-full border',
            selected ? 'border-crimson bg-crimson' : 'border-ink/35',
          )}
        >
          {selected && '✓'}
        </span>
      </div>
      {onEdit ? (
        <Button
          variant="icon"
          aria-label={`编辑${preset.name}`}
          aria-haspopup="dialog"
          className="relative mt-2 flex w-full p-0"
          disabled={disabled}
          onClick={onEdit}
        >
          {seats}
        </Button>
      ) : (
        <div className="mt-2">{seats}</div>
      )}
    </div>
  );
}

export function AssistantSeats({
  directory,
  index,
  disabled,
  onConfigure,
  onRemove,
}: {
  directory: AssistantDirectory;
  index: number;
  disabled: boolean;
  onConfigure?: () => void;
  onRemove?: (slot: number) => void;
}) {
  const actor = useCultivatorIdentity().data?.cultivator;
  const preset = directory.book.presets[index];
  const { characters } = directory;
  const slots = resolveAssistantSlots(preset.slots, characters);
  const configured = preset.slots.some(Boolean);
  const firstEmpty = configured ? slots.indexOf(null) : -1;
  const addClass =
    'border-ink/25 bg-ink/5 text-ink-secondary grid aspect-square place-items-center border border-dashed text-3xl';
  const addSeat = onConfigure ? (
    <Button
      variant="icon"
      disabled={disabled}
      onClick={onConfigure}
      aria-label={`配置${preset.name}`}
      className={cn(addClass, 'hover:text-crimson relative p-0')}
    >
      ＋
    </Button>
  ) : (
    <span aria-hidden className={addClass}>
      ＋
    </span>
  );
  return (
    <span
      className={cn(
        'grid w-full grid-cols-4 gap-2',
        onConfigure
          ? 'sm:gap-4'
          : 'md:grid-cols-[repeat(4,minmax(0,var(--seat-size,1fr)))] md:justify-between',
      )}
    >
      {configured ? (
        <span className="border-ink/25 bg-paper flex aspect-square min-w-0 overflow-hidden border">
          {actor && (
            <CultivatorAvatar
              name={actor.name}
              gender={actor.gender}
              avatarId={actor.avatarId}
              size="96"
            />
          )}
        </span>
      ) : (
        addSeat
      )}
      {slots.map((id, j) => {
        if (j === firstEmpty) return <Fragment key={j}>{addSeat}</Fragment>;
        const person = characters.find((c) => c.id === id);
        const substitute = id !== preset.slots[j];
        const content = person ? (
          <>
            <GameIcon
              value={person.avatarIcon}
              label={person.name}
              purpose="artwork"
              className="size-full"
            />
            {substitute && (
              <span className="bg-paper text-crimson absolute top-0 right-0 px-0.5">
                替补
              </span>
            )}
          </>
        ) : substitute ? (
          '暂无替补'
        ) : (
          <span className="sr-only">空席</span>
        );
        const style = cn(
          'border-ink/25 relative flex aspect-square min-w-0 items-center justify-center overflow-hidden border text-xs',
          person ? 'bg-paper' : 'bg-ink/5 text-ink-secondary border-dashed',
        );
        if (!onRemove || !person)
          return (
            <span key={j} className={cn(style, 'pointer-events-none')}>
              {content}
            </span>
          );
        return (
          <Button
            key={j}
            variant="icon"
            className={cn(style, 'hover:border-crimson p-0')}
            disabled={disabled}
            aria-label={`从${preset.name}移出${person.name}${substitute ? '（替补）' : ''}`}
            onClick={() => onRemove(j)}
          >
            {content}
          </Button>
        );
      })}
    </span>
  );
}
