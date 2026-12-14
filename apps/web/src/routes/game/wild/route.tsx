import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { CombatV6Battle } from '@app/components/feature/combat-v6/CombatV6Battle';
import { CombatV6Page } from '@app/components/feature/combat-v6/CombatV6Page';
import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import { useCombatV6Session } from '@app/components/feature/combat-v6/useCombatV6Session';
import { useQiState } from '@app/components/feature/cultivator/useQiState';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';
import { GameQuickDocks } from '@app/components/game-shell/GameQuickDocks';
import { ImmersiveGameFrame } from '@app/components/game-shell/ImmersiveGameFrame';

import { apiFetch } from '@app/lib/api/fetch';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import {
  useCultivatorCondition,
  useCultivatorIdentity,
  usePlayerSession,
  useSectCombatState,
} from '@app/lib/resources/player';
import { resolveMapReturnHref } from '@app/lib/router/mapNavigation';
import { useStory } from '@app/lib/story/useStory';
import { REALM_ORDER } from '@daoyou/constants/realms';
import type {
  WildRegionView,
  WildSessionView,
} from '@daoyou/contracts/combat/wild';
import { getRealmStageLevel as combatCharacterLevel } from '@daoyou/game-domain/progression';
import type { WildEncounterView } from '@daoyou/game-domain/wild';
import { BEAST_BAG_FULL_CAPTURE_MESSAGE } from '@daoyou/game-rules/beasts/growth';
import { itemDefinition } from '@daoyou/game-rules/inventory';
import { InventoryEquipmentSchema } from '@daoyou/game-rules/inventory/equipment';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { WildSeekingScene } from './WildSeekingScene';

async function api<T>(
  path: string,
  body?: unknown,
  method = 'POST',
): Promise<T> {
  return combatV6Request<T>(
    `/api/combat-v6/wild${path}`,
    body ? mutationBody(body, method) : undefined,
  );
}
export default function WildPage() {
  const [params] = useSearchParams();
  const nodeId = params.get('nodeId') ?? 'SAT_TN_08';
  return <WildRegion key={nodeId} nodeId={nodeId} />;
}
function codexReturnHref(state: unknown) {
  if (!state || typeof state !== 'object' || !('codexReturnTo' in state))
    return null;
  const target = state.codexReturnTo;
  if (
    typeof target !== 'string' ||
    !/^\/game\/beasts\/codex(?:\?species=combat\.wild\.species\.[a-z][a-z0-9-]*)?$/.test(
      target,
    )
  )
    return null;
  return target;
}
function WildRegion({ nodeId }: { nodeId: string }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const mapHref = resolveMapReturnHref(
    `/game/map-v2?nodeId=${encodeURIComponent(nodeId)}`,
    state,
  );
  const codexHref = codexReturnHref(state);
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const build = useSectCombatState();
  const identity = useCultivatorIdentity();
  const player = usePlayerSession();
  const qi = useQiState({
    cultivatorId: player.data?.activeCultivator?.id ?? '',
  });
  const { reload: reloadCondition } = useCultivatorCondition();
  const combat = useCombatV6Session<WildSessionView>('/api/combat-v6/wild');
  const {
    session,
    pending,
    error,
    run,
    acceptSession,
    refresh,
    setError,
    submit,
    resolve,
  } = combat;
  const [region, setRegion] = useState<WildRegionView>();
  const cultivator = identity.data?.cultivator;
  const realmLocked =
    !!region &&
    !!cultivator &&
    REALM_ORDER[cultivator.realm] < REALM_ORDER[region.realmRequirement];
  const [searching, setSearching] = useState(false);
  // 野外办完主线的事，主线追踪要跟上最新的一步。
  const { reload: reloadStory } = useStory();
  const arrived = Boolean(region);
  const settlingBattle = region?.settlingBattleId;
  useEffect(() => {
    if (arrived && !settlingBattle) void reloadStory();
  }, [arrived, reloadStory, settlingBattle]);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const requestId = useRef<string | null>(null);
  const regionRead = useRef<AbortController | null>(null);
  const reloadRegion = useCallback(() => {
    regionRead.current?.abort();
    const controller = new AbortController();
    regionRead.current = controller;
    return combatV6Request<WildRegionView>(
      `/api/combat-v6/wild/regions/${encodeURIComponent(nodeId)}`,
      { signal: controller.signal },
    )
      .then((next) => {
        if (!controller.signal.aborted) setRegion(next);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : '区域加载失败');
      });
  }, [nodeId, setError]);
  useEffect(() => {
    void reloadRegion();
    return () => regionRead.current?.abort();
  }, [reloadRegion]);
  // The region lock is held throughout combat, not only during settlement.
  const settling = session
    ? session.settlement === 'pending'
    : !!region?.settlingBattleId;
  useEffect(() => {
    if (!settling || pending) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const updated = await refresh();
      if (!cancelled && updated === null) await reloadRegion();
      if (!cancelled) timer = setTimeout(() => void poll(), 2000);
    };
    timer = setTimeout(() => void poll(), 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      regionRead.current?.abort();
    };
  }, [settling, pending, refresh, reloadRegion]);
  useEffect(() => {
    if (session?.settlement !== 'settled') return;
    let cancelled = false;
    void Promise.all([reloadRegion(), reloadCondition()]).catch((cause) => {
      if (!cancelled)
        setError(cause instanceof Error ? cause.message : '结算状态刷新失败');
    });
    return () => {
      cancelled = true;
    };
  }, [
    session?.sessionId,
    session?.settlement,
    reloadRegion,
    reloadCondition,
    setError,
  ]);
  const explore = () =>
    run(async () => {
      regionRead.current?.abort();
      setSearching(true);
      requestId.current ??= crypto.randomUUID();
      try {
        const response = apiFetch('/api/combat-v6/wild/explorations', {
          ...mutationBody({ nodeId, requestId: requestId.current }),
          headers: { 'Content-Type': 'application/json' },
        }).then(async (response) => {
          // A definite rejection can use a new key; ambiguous network failures retry the same charge.
          if (!response.ok && response.status < 500) requestId.current = null;
          return consumeResourceMutation<WildEncounterView>(response);
        });
        const [encounter] = await Promise.all([
          response,
          new Promise((resolve) => window.setTimeout(resolve, 800)),
        ]);
        requestId.current = null;
        if (alive.current)
          setRegion((previous) =>
            previous ? { ...previous, encounter } : previous,
          );
      } finally {
        if (alive.current) {
          setSearching(false);
          await reloadRegion();
        }
      }
    });
  const bagFullPrompt = () =>
    infoDialog.openWithPayload(
      <AlertDialog.Surface
        title={'灵兽袋已满'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={() => navigate('/game/beasts')}
              onComplete={() => infoDialog.close()}
            >
              {'前往灵兽袋'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {BEAST_BAG_FULL_CAPTURE_MESSAGE}
      </AlertDialog.Surface>,
    );
  const start = () => {
    if (region?.beastBagFull) {
      bagFullPrompt();
      return;
    }
    return run(async () => {
      const encounter = region?.encounter;
      if (!encounter) return;
      regionRead.current?.abort();
      try {
        acceptSession(
          await api<WildSessionView>('/sessions', {
            encounterId: encounter.id,
          }),
        );
      } finally {
        if (alive.current) await reloadRegion();
      }
    });
  };
  const abandon = () => {
    if (!session) return;
    const closeBattle = () =>
      run(async () => {
        regionRead.current?.abort();
        await api(
          `/sessions/${session.sessionId}`,
          { expectedRevision: session.revision },
          'DELETE',
        );
        acceptSession(null);
        await Promise.all([reloadCondition(), reloadRegion()]);
      });
    if (session.outcome) {
      void closeBattle();
      return;
    }
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={'放弃战斗'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'继续战斗'}
            </AlertDialog.Close>
            <DialogSubmit
              action={closeBattle}
              onComplete={() => confirmationDialog.close()}
              loadingLabel={'正在结束战斗……'}
            >
              {'确认放弃'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          '放弃后会保存当前气血、法力损耗，本次寻觅消耗的天地灵气不退还。确认离开？'
        }
      </AlertDialog.Surface>,
    );
  };
  if (!session) {
    return (
      <>
        <ImmersiveGameFrame
          scrollContent
          showTask={!combat.loading && !!region && !region.settlingBattleId}
        >
          {!combat.loading && region && !region.settlingBattleId ? (
            <GameQuickDocks
              beast={{ blockedReason: pending ? '战斗准备中。' : undefined }}
              foodBlockedReason={pending ? '战斗准备中。' : undefined}
            />
          ) : null}
          <div className="app-safe-area-page bg-paper text-ink min-h-full">
            <nav
              className="mx-auto flex max-w-[1120px] justify-end px-4 pt-2 sm:px-8"
              aria-label="野外导航"
            >
              <ButtonLink href={codexHref ?? mapHref} variant="secondary">
                {codexHref ? '返回图鉴' : '返回地图'}
              </ButtonLink>
            </nav>
            {(error || build.error || qi.error || identity.error) && (
              <div className="mx-auto max-w-2xl px-6 py-3">
                <ContentState
                  kind="error"
                  action={
                    <Button
                      onClick={() =>
                        void Promise.all([refresh(true), reloadRegion()])
                      }
                    >
                      重新载入
                    </Button>
                  }
                >
                  {error || build.error || qi.error || identity.error}
                </ContentState>
              </div>
            )}
            {(combat.loading || !region) && !error ? (
              <GameLoadingState variant="scene" message="正在踏入山野……" />
            ) : region ? (
              <>
                {region.settlingBattleId && (
                  <p
                    className="text-ink-secondary text-center text-sm"
                    role="status"
                  >
                    上场战斗结算中，请稍候。
                  </p>
                )}
                {region.trainingSessionId && (
                  <p className="text-ink-secondary text-center text-sm">
                    请先
                    <Link to="/game/training-room" className="underline">
                      结束当前训练
                    </Link>
                    。
                  </p>
                )}
                {realmLocked && (
                  <p
                    className="text-ink-secondary px-6 py-2 text-center text-sm"
                    role="status"
                  >
                    此处需要达到{region.realmRequirement}期后寻觅。
                  </p>
                )}
                <WildSeekingScene
                  region={region}
                  searching={searching}
                  starting={pending && !searching}
                  unavailable={
                    !cultivator ||
                    realmLocked ||
                    !!region.trainingSessionId ||
                    !!region.settlingBattleId
                  }
                  ownerLevel={
                    cultivator
                      ? combatCharacterLevel(
                          cultivator.realm,
                          cultivator.realm_stage,
                        )
                      : null
                  }
                  qi={qi.state?.current ?? null}
                  onSearch={explore}
                  onStart={start}
                />
              </>
            ) : null}
          </div>
        </ImmersiveGameFrame>
        <AlertDialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
        <AlertDialog.Root handle={confirmationDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
    );
  }
  return (
    <>
      <CombatV6Page
        title={region?.name ?? '野外寻觅'}
        error={error || undefined}
        onRetry={
          error
            ? () => void Promise.all([refresh(true), reloadRegion()])
            : undefined
        }
        active
        back={mapHref}
        backLabel="返回地图"
      >
        {session && (
          <CombatV6Battle
            key={session.sessionId}
            title={region?.name ?? '野外探索'}
            session={session}
            pending={pending}
            shown={combat.shown}
            log={combat.log}
            playing={combat.playing}
            onCommand={submit}
            onResolve={resolve}
            onAuto={combat.submitAuto}
            onClose={abandon}
            back={mapHref}
            backLabel="返回地图"
          />
        )}
        {session?.settlement === 'settled' &&
        !combat.playing &&
        session.itemRewards?.length ? (
          <p role="status" className="mt-3 text-sm">
            获得{' '}
            {session.itemRewards
              .map(
                (item) =>
                  `${item.definitionId === 'equipment.v6' ? InventoryEquipmentSchema.parse(item.instanceData).name : itemDefinition(item.definitionId).name} ×${item.quantity}`,
              )
              .join('、')}
            。已收存，背包不足的部分自动存入洞府储藏室。
          </p>
        ) : null}
      </CombatV6Page>
      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
      <AlertDialog.Root handle={confirmationDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
