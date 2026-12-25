import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';
import { resolveAssistantSlots } from '@daoyou/game-rules/assistants/recommend';
import { AssistantAvatar } from './AssistantAvatar';
import {
  useAssistantActions,
  type AssistantActionProps,
} from './useAssistantActions';
import { useAssistantDirectory } from './useAssistantDirectory';

export function AssistantQuickSwitch() {
  const { directory, error, reload, update } = useAssistantDirectory();
  if (error)
    return (
      <ContentState
        kind="error"
        action={<Button onClick={() => void reload()}>重试</Button>}
      >
        {error}
      </ContentState>
    );
  if (!directory)
    return <GameLoadingState variant="inline" message="正在读取阵容……" />;
  return (
    <Presets
      directory={directory}
      reload={reload}
      update={update}
      stale={false}
    />
  );
}

function Presets(props: AssistantActionProps) {
  const { book, characters } = props.directory;
  const { busy, save } = useAssistantActions(props);
  return (
    <VerticalScroll className="flex-1" label="助阵预设" aria-busy={busy}>
      <ul className="divide-ink-border divide-y">
        {book.presets.map((preset, index) => {
          const slots = resolveAssistantSlots(preset.slots, characters);
          return (
            <li key={index} className="space-y-1 py-2">
              <div className="flex min-h-11 items-center justify-between gap-2">
                <strong className="min-w-0 wrap-anywhere">{preset.name}</strong>
                {book.active === index ? (
                  <StatusLabel className="shrink-0" tone="good">
                    使用中
                  </StatusLabel>
                ) : (
                  <Button
                    variant="primary"
                    className="min-h-11 shrink-0"
                    aria-label={`启用${preset.name}`}
                    disabled={busy}
                    onClick={() => void save({ active: index })}
                  >
                    启用
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1 text-center text-sm">
                {slots.map((id, j) => {
                  const person = characters.find((c) => c.id === id);
                  return (
                    <div
                      key={j}
                      className="flex min-w-0 flex-col items-center justify-center"
                    >
                      {person ? (
                        <>
                          <AssistantAvatar person={person} />
                          <span>
                            {person.name}
                            {id !== preset.slots[j] && (
                              <StatusLabel tone="info"> · 替补</StatusLabel>
                            )}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-secondary">
                          {preset.slots[j] ? '暂无替补' : '空席'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="border-ink-border flex min-h-11 items-center justify-end border-t">
        {book.active === null ? (
          <StatusLabel>未启用助阵</StatusLabel>
        ) : (
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={busy}
            onClick={() => void save({ active: null })}
          >
            不启用助阵
          </Button>
        )}
      </div>
    </VerticalScroll>
  );
}
