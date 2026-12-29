import { Switch } from '@app/components/design-system/choices';
import { AssistantSeats } from '@app/components/feature/assistants/AssistantPresetCard';
import { useAssistantDirectory } from '@app/components/feature/assistants/useAssistantDirectory';
import { Card } from '@app/components/design-system/card';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { GameQuickDocks } from '@app/components/game-shell/GameQuickDocks';
import { CombatV6Battle } from '@app/components/feature/combat-v6/CombatV6Battle';
import { CombatV6Page } from '@app/components/feature/combat-v6/CombatV6Page';
import { combatV6Request as request } from '@app/components/feature/combat-v6/request';
import { useCombatV6Session } from '@app/components/feature/combat-v6/useCombatV6Session';


import { useSectCombatState } from '@app/lib/resources/player';
import type { CombatV6TrainingSessionViewV1 } from '@daoyou/contracts/combat';
import { useEffect, useState, type ReactNode } from 'react';

type ContentView = {
  tiers: readonly (60 | 120 | 180)[];
  encounters: Array<{ id: string; name: string; supportsAssistants: boolean }>;
};

function EncounterSelection({
  content,
  pending,
  onCreate,
}: {
  content: ContentView;
  pending: boolean;
  onCreate: (
    encounterId: string,
    tier: 60 | 120 | 180,
    useAssistants: boolean,
  ) => void;
}) {
  const [encounterId, setEncounterId] = useState(
    content.encounters[0]?.id ?? '',
  );
  const [carry, setCarry] = useState(true);
  const allowed = content.encounters.find(
    (e) => e.id === encounterId,
  )?.supportsAssistants;
  const { directory, error } = useAssistantDirectory(!!allowed);
  const [tier, setTier] = useState<60 | 120 | 180>(60);
  return (
    <Card variant="elevated" padding="lg">
      <h2 className="font-heading text-xl">选择演武场景</h2>
      <p className="text-ink-secondary mt-2 text-sm">
        训练没有奖励，战斗中的资源损耗不会保留到角色身上。
      </p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span>场景</span>
          <SelectField
            size="sm"
            value={encounterId}
            onValueChange={(nextValue) => setEncounterId(nextValue)}
          >
            {content.encounters.map((encounter) => (
              <SelectOption key={encounter.id} value={encounter.id}>
                {encounter.name}
              </SelectOption>
            ))}
          </SelectField>
        </label>
        <label className="space-y-1 text-sm">
          <span>训练档位</span>
          <SelectField
            size="sm"
            value={tier}
            onValueChange={(nextValue) =>
              setTier(Number(nextValue) as 60 | 120 | 180)
            }
          >
            {content.tiers.map((value) => (
              <SelectOption key={value} value={value}>
                {value} 级
              </SelectOption>
            ))}
          </SelectField>
        </label>
      </div>
      {allowed && (
        <div className="mt-4 space-y-2">
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={carry} onCheckedChange={setCarry} />
            携带当前助战
          </label>
          {carry && (
            <div className="text-ink-secondary max-w-64 text-sm">
              {error ||
                (!directory ? (
                  '正在读取阵容……'
                ) : directory.book.active === null ? (
                  '未启用助战'
                ) : (
                  <AssistantSeats
                    directory={directory}
                    index={directory.book.active}
                    disabled
                  />
                ))}
            </div>
          )}
        </div>
      )}
      <div className="mt-4">
        <Button
          variant="primary"
          loading={pending}
          disabled={!encounterId}
          onClick={() => onCreate(encounterId, tier, !!allowed && carry)}
        >
          开始训练
        </Button>
      </div>
    </Card>
  );
}

export default function TrainingRoomPage() {
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const buildQuery = useSectCombatState();
  const build = buildQuery.data;
  const trainingAvailable = !!build?.membershipId && !!build.sectId;
  const [content, setContent] = useState<ContentView>();
  const combat = useCombatV6Session<CombatV6TrainingSessionViewV1>(
    '/api/combat-v6/training',
    trainingAvailable,
  );
  const { session, pending, error, run, acceptSession, submit, resolve } =
    combat;
  const [contentError, setContentError] = useState('');
  useEffect(() => {
    if (!trainingAvailable) return;
    const controller = new AbortController();
    request<ContentView>('/api/combat-v6/training/content', {
      signal: controller.signal,
    })
      .then((next) => {
        if (!controller.signal.aborted) setContent(next);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setContentError(
            cause instanceof Error ? cause.message : '训练内容加载失败',
          );
      });
    return () => controller.abort();
  }, [trainingAvailable]);

  const loading =
    buildQuery.loading ||
    (trainingAvailable && (combat.loading || (!content && !contentError)));
  const shownError = error || contentError || buildQuery.error || '';

  return (
    <>
      <CombatV6Page
        title="练功房"
        loading={loading && !session}
        error={shownError}
        onRetry={error ? () => void combat.refresh(true) : undefined}
        active={!!session}
      >
        {!loading && trainingAvailable && session === null ? (
          <GameQuickDocks
            foodBlockedReason={pending ? '战斗准备中。' : undefined}
          />
        ) : null}
        {!loading && build && !build.membershipId ? (
          <Card variant="highlighted" padding="lg">
            <h2 className="font-heading text-xl">尚无有效宗门</h2>
            <p className="text-ink-secondary mt-2 text-sm">
              加入可演武的宗门后，才能使用练功房。
            </p>
            <div className="mt-3">
              <ButtonLink href="/game/sect" variant="primary">
                前往宗门
              </ButtonLink>
            </div>
          </Card>
        ) : null}
        {!loading && build?.membershipId && !build.sectId ? (
          <Card variant="highlighted" padding="lg">
            当前宗门暂时无法使用练功房。
          </Card>
        ) : null}
        {!loading && trainingAvailable && content && session === null ? (
          <EncounterSelection
            content={content}
            pending={pending}
            onCreate={(encounterId, tier, useAssistants) =>
              void run(async () => {
                acceptSession(
                  await request<CombatV6TrainingSessionViewV1>(
                    '/api/combat-v6/training/sessions',
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        encounterId,
                        tier,
                        useAssistants,
                      }),
                    },
                  ),
                );
              })
            }
          />
        ) : null}
        {session ? (
          <CombatV6Battle
            key={session.sessionId}
            title={
              content?.encounters.find((e) => e.id === session.encounterId)
                ?.name ?? '练功房'
            }
            session={session}
            pending={pending}
            back="/game"
            backLabel="返回洞府"
            shown={combat.shown}
            log={combat.log}
            playing={combat.playing}
            onCommand={submit}
            onResolve={resolve}
            onAuto={combat.submitAuto}
            onClose={() => {
              const closeTraining = () =>
                run(async () => {
                  await request(
                    `/api/combat-v6/training/sessions/${session.sessionId}`,
                    {
                      method: 'DELETE',
                      body: JSON.stringify({
                        expectedRevision: session.revision,
                      }),
                    },
                  );
                  acceptSession(null);
                });
              if (session.outcome) {
                void closeTraining();
                return;
              }
              confirmationDialog.openWithPayload(
                <AlertDialog.Surface
                  title={'放弃训练'}
                  footer={
                    <DialogActions>
                      <AlertDialog.Close
                        render={<Button variant="secondary" />}
                      >
                        {'继续训练'}
                      </AlertDialog.Close>
                      <DialogSubmit
                        action={closeTraining}
                        onComplete={() => confirmationDialog.close()}
                        loadingLabel={'正在结束训练……'}
                      >
                        {'确认放弃'}
                      </DialogSubmit>
                    </DialogActions>
                  }
                >
                  {
                    '结束后将离开当前战斗。训练没有奖励，战斗中的资源损耗不会保留到角色身上。'
                  }
                </AlertDialog.Surface>,
              );
            }}
          />
        ) : null}
      </CombatV6Page>
      <AlertDialog.Root handle={confirmationDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
