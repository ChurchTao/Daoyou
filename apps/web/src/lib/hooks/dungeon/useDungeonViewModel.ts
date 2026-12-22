import { useQiActionConfirm } from '@app/components/feature/cultivator/useQiActionConfirm';
import { QI_ACTION_COSTS } from '@daoyou/game-content/qi/config';
import type { AssistantSelection } from '@daoyou/game-domain/assistants';
import type {
  DungeonRecoverAction,
  DungeonSettlement,
  DungeonState,
} from '@daoyou/game-domain/dungeon';
import type {
  ExorcismRunState,
  ExorcismSupplyChoice,
} from '@daoyou/game-domain/dungeon/exorcism';
import type {
  MysteryAction,
  MysteryAnswers,
  MysteryEvidence,
  MysteryPlayerView,
} from '@daoyou/game-domain/dungeon/mystery';
import type { ResourceOperation } from '@daoyou/game-domain/resources';
import { useMemo } from 'react';
import type { BattleCallbackData } from './types';
import { useDungeonActions, type DungeonMode } from './useDungeonActions';
import { useDungeonState } from './useDungeonState';

/**
 * 副本视图状态类型
 */
export type DungeonViewState =
  | { type: 'loading' }
  | { type: 'not_authenticated' }
  | {
      type: 'map_selection';
      preSelectedNodeId: string | null;
    }
  /** 旧版回合制留下的未完成副本：只能结束探索。 */
  | { type: 'legacy'; state: DungeonState }
  | { type: 'mystery'; state: DungeonState; view: MysteryPlayerView }
  /** 除祟补给点。 */
  | { type: 'exorcism_supply'; state: DungeonState; run: ExorcismRunState }
  | { type: 'battle_preparation'; state: DungeonState }
  | {
      type: 'in_battle';
      battleId: string;
      state: DungeonState;
    }
  | { type: 'recoverable_error'; state: DungeonState }
  | {
      type: 'settlement';
      mapNodeId: string;
      settlement?: DungeonSettlement;
      realGains?: ResourceOperation[];
      mystery?: MysteryPlayerView;
      exorcism?: ExorcismRunState;
    };

export type DungeonMutationResolution =
  | { type: 'none' }
  | { type: 'refresh' }
  | { type: 'state'; state: DungeonState }
  | {
      type: 'settlement';
      settlement?: DungeonSettlement;
      realGains?: ResourceOperation[];
      state?: DungeonState;
    }
  | { type: 'clear' };

export function resolveDungeonMutationResult(
  data:
    | {
        conflict?: boolean;
        state?: DungeonState;
        isFinished?: boolean;
        settlement?: DungeonSettlement;
        realGains?: ResourceOperation[];
        success?: boolean;
      }
    | null
    | undefined,
): DungeonMutationResolution {
  if (!data) return { type: 'none' };
  if (data.conflict) return { type: 'refresh' };
  if (data.isFinished) {
    return {
      type: 'settlement',
      settlement: data.settlement,
      realGains: data.realGains,
      state: data.state,
    };
  }
  if (data.state) return { type: 'state', state: data.state };
  if (data.success) return { type: 'clear' };
  return { type: 'none' };
}

/**
 * 副本视图模型 Hook
 */
export function useDungeonViewModel(
  hasCultivator: boolean,
  cultivatorId: string | undefined,
  preSelectedNodeId: string | null,
) {
  // 副本状态管理
  const {
    state,
    setState,
    loading: stateLoading,
    refresh,
    error: readError,
    dismissSettlement,
  } = useDungeonState(cultivatorId);
  const {
    startDungeon,
    beginBattle,
    previewBattle,
    quitDungeon,
    recoverDungeon,
    mysteryAct,
    mysteryDeduce,
    mysteryTalk,
    mysteryGuard,
    exorcismSupply,
    exorcismRetreat,
    processing,
    dialogOutlet: actionDialog,
  } = useDungeonActions(refresh, state);

  const { openQiActionConfirm, dialogOutlet: qiDialog } = useQiActionConfirm();

  /**
   * 计算当前视图状态
   */
  const viewState = useMemo<DungeonViewState>(() => {
    // 加载中
    if (stateLoading && !state) {
      return { type: 'loading' };
    }

    // 未认证
    if (!hasCultivator) {
      return { type: 'not_authenticated' };
    }

    if (state?.status === 'FINISHED' || state?.isFinished) {
      return {
        type: 'settlement',
        mapNodeId: state.mapNodeId,
        settlement: state.settlement,
        realGains: state.realGains,
        mystery: state.mysteryView,
        exorcism: state.exorcism,
      };
    }

    if (state?.status === 'WAITING_BATTLE' && state.encounter) {
      return { type: 'battle_preparation', state };
    }

    if (state?.status === 'IN_BATTLE' && state.activeBattleId) {
      return { type: 'in_battle', battleId: state.activeBattleId, state };
    }

    if (state?.status === 'RECOVERABLE_ERROR') {
      return { type: 'recoverable_error', state };
    }

    if (state?.exorcism && state.status === 'EXPLORING') {
      return { type: 'exorcism_supply', state, run: state.exorcism };
    }

    if (state?.mysteryView && state.status === 'EXPLORING') {
      return { type: 'mystery', state, view: state.mysteryView };
    }

    if (state && !state.mysteryView) {
      return { type: 'legacy', state };
    }

    // 地图选择
    return {
      type: 'map_selection',
      preSelectedNodeId,
    };
  }, [stateLoading, hasCultivator, state, preSelectedNodeId]);

  /**
   * 操作：启动副本
   */
  const handleStartDungeon = async (
    nodeId: string,
    mode: DungeonMode = 'mystery',
  ) => {
    const exorcism = mode === 'exorcism';
    openQiActionConfirm({
      actionName: exorcism ? '云游·除祟' : '云游·探秘',
      qiCost: exorcism
        ? QI_ACTION_COSTS.exorcism_start
        : QI_ACTION_COSTS.dungeon_start,
      confirmLabel: exorcism ? '开始除祟' : '开始探索',
      details: exorcism
        ? '每战可调整同行，道友每场满状态入战，自行出手。人物与灵兽以当前气血、法力入场，战后结算损耗。战间可调息、服用丹药或灵果，也可付费休养灵兽。灵气开局即扣，首领随开局确定。'
        : undefined,
      onConfirm: async () => {
        const newState = await startDungeon(nodeId, mode);
        if (newState) {
          setState(newState);
        }
      },
    });
  };

  const handleRecoverDungeon = async (action: DungeonRecoverAction) => {
    const data = await recoverDungeon(action);
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
  };

  const applyMutationResult = async (
    data: Parameters<typeof resolveDungeonMutationResult>[0],
  ) => {
    const resolution = resolveDungeonMutationResult(data);
    if (resolution.type === 'refresh') {
      refresh();
      return;
    }
    if (resolution.type === 'state') {
      setState(resolution.state);
    } else if (resolution.type === 'settlement') {
      setState((prev) => {
        const base = resolution.state ?? prev;
        return base
          ? {
              ...base,
              isFinished: true,
              settlement: resolution.settlement,
              realGains: resolution.realGains,
            }
          : null;
      });
    } else if (resolution.type === 'clear') {
      setState(null);
    }
  };

  const handleMysteryAct = async (action: MysteryAction) => {
    if (!state?.runId || !state.mysteryView) return;
    const data = await mysteryAct(state.runId, state.mysteryView.turn, action);
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
  };

  const handleMysteryGuard = async (guardId: string) => {
    if (!state?.runId || !state.mysteryView) return;
    const data = await mysteryGuard(
      state.runId,
      state.mysteryView.turn,
      guardId,
    );
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
  };

  const handleMysteryTalk = async (npcId: string, question: string) => {
    if (!state?.runId || !state.mysteryView) return false;
    const data = await mysteryTalk(
      state.runId,
      state.mysteryView.turn,
      npcId,
      question,
    );
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
    return data !== null;
  };

  const handleMysteryDeduce = async (
    answers: MysteryAnswers,
    evidence: MysteryEvidence,
  ) => {
    if (!state?.runId) return;
    const data = await mysteryDeduce(state.runId, answers, evidence);
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
  };

  /**
   * 操作：退出副本
   */
  const handleQuitDungeon = async (): Promise<boolean> => {
    const data = await quitDungeon();
    if (!data) return false;
    await applyMutationResult(
      data as Parameters<typeof resolveDungeonMutationResult>[0],
    );
    return true;
  };

  /**
   * 操作：战斗完成
   */
  const handleBattleComplete = (data: BattleCallbackData | null) => {
    if (data?.isFinished) {
      setState((prev) =>
        prev
          ? {
              ...prev,
              isFinished: true,
              settlement: data.settlement,
              realGains: data.realGains,
              // 解谜对决结束后评分随最终状态下发。
              mysteryView: data.dungeonState?.mysteryView ?? prev.mysteryView,
              exorcism: data.dungeonState?.exorcism ?? prev.exorcism,
            }
          : null,
      );
    } else if (data) {
      setState(data.dungeonState ?? null);
    } else {
      refresh();
    }
  };

  return {
    actionDialog,
    qiDialog,
    viewState,
    processing: processing || stateLoading || !!readError,
    readError,
    refreshing: stateLoading,
    refresh,
    dismissSettlement,
    actions: {
      previewBattle: async (
        selection: AssistantSelection,
        reloadParty: () => Promise<void>,
      ) => {
        if (!state?.encounter) return;
        const result = await previewBattle(state.encounter.id, selection);
        if (result?.state) setState(result.state);
        else await reloadParty();
      },
      beginBattle: async (reloadParty: () => Promise<void>) => {
        if (!state?.encounter) return;
        const result = await beginBattle(state.encounter.id);
        if (!result) await reloadParty();
        await applyMutationResult(result);
      },
      startDungeon: handleStartDungeon,
      quitDungeon: handleQuitDungeon,
      recoverDungeon: handleRecoverDungeon,
      completeBattle: handleBattleComplete,
      mysteryAct: handleMysteryAct,
      mysteryDeduce: handleMysteryDeduce,
      mysteryTalk: handleMysteryTalk,
      mysteryGuard: handleMysteryGuard,
      exorcismSupply: async (choice: ExorcismSupplyChoice) => {
        await applyMutationResult(
          (await exorcismSupply(choice)) as Parameters<
            typeof resolveDungeonMutationResult
          >[0],
        );
      },
      refreshState: refresh,
      exorcismRetreat: async (title: string, content: string) => {
        await applyMutationResult(
          (await exorcismRetreat(title, content)) as Parameters<
            typeof resolveDungeonMutationResult
          >[0],
        );
      },
    },
  };
}
