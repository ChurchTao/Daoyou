import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { AssistantEditor } from '@app/components/feature/assistants/AssistantEditor';
import { useAssistantDirectory } from '@app/components/feature/assistants/useAssistantDirectory';
import { useBeastPicker } from '@app/components/feature/beasts/useBeastPicker';
import { GameSceneFrame, GameSceneLoading } from '@app/components/game-shell';
import { useCultivatorIdentity } from '@app/lib/resources/player';
export default function AssistantsPage() {
  const identity = useCultivatorIdentity();
  const actor = identity.data?.cultivator;
  return (
    <GameSceneFrame variant="lite">
      {actor ? (
        <Directory key={actor.id} name={actor.name} />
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

function Directory({ name }: { name: string }) {
  const { directory, error, reload, update } = useAssistantDirectory();
  const {
    data,
    loading,
    error: beastError,
  } = useBeastPicker({ location: 'bag' });
  const beast = loading
    ? '读取中…'
    : beastError
      ? '暂不可查'
      : (data?.beasts.find((b) => b.id === data.lineup.leadBeastId)?.name ??
        '未安排');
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
          name={name}
          beast={beast}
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
