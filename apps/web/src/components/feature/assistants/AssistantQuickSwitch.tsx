import { StatusLabel } from '@app/components/design-system/badge';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';
import { useNavigate } from 'react-router';
import { AssistantPresetCard } from './AssistantPresetCard';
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
  const navigate = useNavigate();
  const { book } = props.directory;
  const { busy, save } = useAssistantActions(props);
  return (
    <>
      <VerticalScroll
        className="min-h-0 flex-1"
        label="助阵预设"
        aria-busy={busy}
      >
        <ul className="space-y-2 py-1">
          {book.presets.map((_, index) => (
            <li key={index}>
              <AssistantPresetCard
                directory={props.directory}
                index={index}
                onConfigure={async () => {
                  if (book.active === index || (await save({ active: index })))
                    void navigate('/game/assistants');
                }}
                disabled={busy}
                onSelect={() => void save({ active: index })}
              />
            </li>
          ))}
        </ul>
      </VerticalScroll>
      <div className="border-ink-border flex min-h-11 items-center justify-between border-t">
        <ButtonLink
          href="/game/assistants"
          variant="primary"
          className="min-h-11"
        >
          前往道友录
        </ButtonLink>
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
    </>
  );
}
