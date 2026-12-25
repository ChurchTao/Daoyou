import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { AssistantEditor } from '@app/components/feature/assistants/AssistantEditor';
import { useAssistantDirectory } from '@app/components/feature/assistants/useAssistantDirectory';
import { GameSceneFrame, GameSceneLoading } from '@app/components/game-shell';
import { useCultivatorIdentity } from '@app/lib/resources/player';
export default function AssistantsPage() {
  const identity = useCultivatorIdentity();
  const actor = identity.data?.cultivator;
  return (
    <GameSceneFrame
      variant="workflow"
      identityOverride={{ label: '道友录', summary: '' }}
    >
      {actor ? (
        <Directory key={actor.id} />
      ) : identity.error ? (
        <ContentState
          kind="error"
          action={<Button onClick={() => void identity.retry()}>重试</Button>}
        >
          {identity.error}
        </ContentState>
      ) : (
        <GameSceneLoading message="正在查阅道友录……" />
      )}
    </GameSceneFrame>
  );
}

function Directory() {
  const { directory, error, reload, update } = useAssistantDirectory();
  return (
    <>
      {error && (
        <ContentState
          kind="error"
          action={<Button onClick={() => void reload()}>重试</Button>}
        >
          {error}
        </ContentState>
      )}
      {directory ? (
        <AssistantEditor
          directory={directory}
          reload={reload}
          stale={!!error}
          update={update}
        />
      ) : (
        !error && <GameSceneLoading message="正在查阅道友录……" />
      )}
    </>
  );
}
