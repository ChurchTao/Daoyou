import { Toast } from '@app/components/design-system/toast';
import {
  getQiErrorMessage,
  useQiActionConfirm,
} from '@app/components/feature/cultivator/useQiActionConfirm';
import { ApiFailure, postEvents } from '@app/lib/api/postEvents';
import { useTaskList } from '@app/lib/hooks/useTaskList';
import { playerTaskSummaryResource } from '@app/lib/resources/definitions';
import { useSingletonResource } from '@app/lib/resources/hooks';
import { useResourceMutation } from '@app/lib/resources/mutations';
import {
  useCultivatorCondition,
  useCultivatorCurrency,
  useCultivatorIdentity,
  useCultivatorProgress,
  usePlayerSession,
} from '@app/lib/resources/player';
import { findCurrentMajorBreakthroughTask } from '@app/lib/tasks/taskClient';
import type {
  RetreatAction,
  RetreatResultData,
  RetreatStreamEvent,
} from '@daoyou/contracts/retreat';
import type { Cultivator } from '@daoyou/game-domain/character';
import type { TaskInstance } from '@daoyou/game-domain/tasks';
import {
  calculateBreakthroughChance,
  getNextStage,
} from '@daoyou/game-rules/cultivation';
import { getRetreatQiCost } from '@daoyou/game-rules/qi';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  buildBreakthroughChancePresentation,
  type BreakthroughChancePresentation,
} from './breakthroughChancePresentation';
import {
  buildRetreatEfficiencyModel,
  type RetreatEfficiencyModel,
} from './retreatEfficiency';
import {
  consumeRetreatEvents,
  isSuccessfulBreakthrough,
  type ReincarnateContextData,
} from './retreatStream';

export interface CultivationProgressData {
  cultivation_exp: number;
  exp_cap: number;
  comprehension_insight: number;
  percent: number;
  canBreakthrough: boolean;
  breakthroughType: 'forced' | 'normal' | 'perfect' | null;
}

type RetreatCultivatorView = Pick<
  Cultivator,
  | 'id'
  | 'name'
  | 'gender'
  | 'realm'
  | 'realm_stage'
  | 'age'
  | 'lifespan'
  | 'pre_heaven_fates'
> & {
  condition: NonNullable<Cultivator['condition']>;
  cultivation_progress: NonNullable<Cultivator['cultivation_progress']>;
};

export interface BreakthroughChancePreviewData extends BreakthroughChancePresentation {
  recommendation: string;
}

export interface UseRetreatViewModelReturn {
  dialogOutlet: import('react').ReactNode;
  cultivator: RetreatCultivatorView | null;
  isLoading: boolean;
  note: string | undefined;
  remainingLifespan: number;
  cultivationProgress: CultivationProgressData | null;
  retreatEfficiency: RetreatEfficiencyModel | null;
  breakthroughPreview: BreakthroughChancePreviewData | null;
  currentMajorTask: TaskInstance | null;
  isMajorBreakthrough: boolean;
  majorBreakthroughBlocked: boolean;
  tasksLoading: boolean;
  taskError: string | undefined;
  reloadTasks: () => Promise<void>;

  retreatYears: string;
  handleRetreatYearsChange: (value: string) => void;

  retreatLoading: boolean;
  retreatResult: RetreatResultData | null;
  retreatResultOpen: boolean;
  retreatResultStreaming: boolean;
  celebrationTick: number;
  showBreakthroughConfirm: boolean;

  handleRetreat: () => Promise<void>;
  handleBreakthroughClick: () => void;
  handleBreakthrough: () => Promise<void>;
  closeBreakthroughConfirm: () => void;
  closeRetreatResult: () => void;
  handleGoReincarnate: () => void;
}

interface RetreatFailurePayload {
  error?: string;
  errorCode?: string;
  message?: string;
}

type RetreatRequestOutcome =
  { ok: true } | { ok: false; payload: RetreatFailurePayload | null };

export function useRetreatViewModel(): UseRetreatViewModelReturn {
  const profile = useCultivatorIdentity();
  const condition = useCultivatorCondition();
  const currency = useCultivatorCurrency();
  const progress = useCultivatorProgress();
  const playerSession = usePlayerSession();
  const identity = profile.data?.cultivator;
  const cultivator = useMemo<RetreatCultivatorView | null>(
    () =>
      identity && condition.data && progress.data
        ? {
            id: identity.id,
            name: identity.name,
            gender: identity.gender,
            realm: identity.realm,
            realm_stage: identity.realm_stage,
            age: identity.age,
            lifespan: identity.lifespan,
            pre_heaven_fates: identity.pre_heaven_fates,
            condition: condition.data,
            cultivation_progress: progress.data,
          }
        : null,
    [condition.data, identity, progress.data],
  );
  const isLoading =
    profile.loading ||
    condition.loading ||
    progress.loading ||
    playerSession.loading;
  const note = playerSession.data?.note;
  const { add: addToast } = Toast.useToastManager();
  const { openQiActionConfirm, dialogOutlet } = useQiActionConfirm();
  const { consumeChanges } = useResourceMutation();
  const navigate = useNavigate();
  const {
    tasks,
    loading: tasksLoading,
    error: taskError,
    reload: reloadTasks,
  } = useTaskList(cultivator?.id);
  const taskSummary = useSingletonResource(playerTaskSummaryResource);
  const [retreatYears, setRetreatYears] = useState('10');
  const requestInFlight = useRef(false);
  const [retreatResult, setRetreatResult] = useState<RetreatResultData | null>(
    null,
  );
  const [retreatResultOpen, setRetreatResultOpen] = useState(false);
  const [retreatResultStreaming, setRetreatResultStreaming] = useState(false);
  const [celebrationTick, setCelebrationTick] = useState(0);
  const [retreatLoading, setRetreatLoading] = useState(false);
  const [showBreakthroughConfirm, setShowBreakthroughConfirm] = useState(false);
  const [reincarnateContext, setReincarnateContext] =
    useState<ReincarnateContextData | null>(null);

  const remainingLifespan = useMemo(() => {
    if (!cultivator) return 0;
    return Math.max(cultivator.lifespan - cultivator.age, 0);
  }, [cultivator]);

  const cultivationProgress = useMemo((): CultivationProgressData | null => {
    if (!cultivator?.cultivation_progress) return null;

    const progress = cultivator.cultivation_progress;
    const percent = Math.floor(
      (progress.cultivation_exp / progress.exp_cap) * 100,
    );
    const canBreakthrough = percent >= 60;

    let breakthroughType: 'forced' | 'normal' | 'perfect' | null = null;
    if (percent >= 100 && progress.comprehension_insight >= 50) {
      breakthroughType = 'perfect';
    } else if (percent >= 80) {
      breakthroughType = 'normal';
    } else if (percent >= 60) {
      breakthroughType = 'forced';
    }

    return {
      cultivation_exp: progress.cultivation_exp,
      exp_cap: progress.exp_cap,
      comprehension_insight: progress.comprehension_insight,
      percent,
      canBreakthrough,
      breakthroughType,
    };
  }, [cultivator]);

  const retreatEfficiency = useMemo((): RetreatEfficiencyModel | null => {
    if (!cultivator) return null;
    return buildRetreatEfficiencyModel({
      cultivator,
      retreatYears,
    });
  }, [cultivator, retreatYears]);

  const nextBreakthrough = useMemo(() => {
    if (!cultivator) {
      return null;
    }

    return getNextStage(cultivator.realm, cultivator.realm_stage);
  }, [cultivator]);

  const isMajorBreakthrough = Boolean(
    cultivator &&
    nextBreakthrough &&
    nextBreakthrough.realm !== cultivator.realm,
  );

  const currentMajorTask = useMemo(
    () => (tasks ? findCurrentMajorBreakthroughTask(cultivator, tasks) : null),
    [cultivator, tasks],
  );

  const majorBreakthroughBlocked = Boolean(
    isMajorBreakthrough &&
    (!currentMajorTask || currentMajorTask.status !== 'completed'),
  );

  const breakthroughPreview =
    useMemo((): BreakthroughChancePreviewData | null => {
      if (!cultivator || !cultivationProgress?.canBreakthrough) {
        return null;
      }

      try {
        const result = calculateBreakthroughChance(cultivator);

        return {
          ...buildBreakthroughChancePresentation({
            modifiers: result.modifiers,
            finalChance: result.chance,
          }),
          recommendation: result.recommendation,
        };
      } catch {
        return null;
      }
    }, [cultivator, cultivationProgress?.canBreakthrough]);

  const handleRetreatYearsChange = useCallback((value: string) => {
    const numeric = value.replace(/[^\d]/g, '');
    setRetreatYears(numeric);
  }, []);

  const streamRetreatAction = useCallback(
    async (body: {
      action: RetreatAction;
      years?: number;
    }): Promise<RetreatRequestOutcome> => {
      if (!cultivator || requestInFlight.current) return { ok: true };
      requestInFlight.current = true;
      // Keep the key after a lost response, including across page reloads.
      const storageKey = `retreat-request:${cultivator.id}:${body.action}:${body.years ?? 0}`;
      const cultivatorSnapshot = cultivator
        ? {
            name: cultivator.name,
            realm: cultivator.realm,
            realm_stage: cultivator.realm_stage,
          }
        : null;

      setRetreatLoading(true);
      setRetreatResult(null);
      setRetreatResultOpen(false);
      setRetreatResultStreaming(false);
      setReincarnateContext(null);

      try {
        const requestId =
          window.sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
        window.sessionStorage.setItem(storageKey, requestId);
        try {
          await consumeRetreatEvents(
            postEvents<RetreatStreamEvent>('/api/stream/cultivator/retreat', {
              ...body,
              requestId,
            }),
            {
              cultivatorSnapshot,
              onResult: (result) => {
                window.sessionStorage.removeItem(storageKey);
                setRetreatResult(result);
                setRetreatResultOpen(true);
                setRetreatResultStreaming(Boolean(result.storyType));

                if (isSuccessfulBreakthrough(result)) {
                  setCelebrationTick((current) => current + 1);
                }
              },
              onStoryUpdate: setRetreatResult,
              onReincarnateContext: setReincarnateContext,
              onState: (state) => {
                if (state.replayed) {
                  profile.invalidate();
                  condition.invalidate();
                  progress.invalidate();
                  currency.invalidate();
                  playerSession.invalidate();
                  void reloadTasks();
                  taskSummary.invalidate();
                }
                if (state.changes.length === 0) return;
                consumeChanges(state);
              },
              onError: (message) => {
                setRetreatResultStreaming(false);
                addToast({
                  title: message,
                  type: 'warning',
                });
              },
            },
          );
          return { ok: true };
        } catch (error) {
          if (error instanceof ApiFailure) {
            return {
              ok: false,
              payload: (error.payload ?? null) as RetreatFailurePayload | null,
            };
          }
          throw error;
        }
      } finally {
        requestInFlight.current = false;
        setRetreatResultStreaming(false);
        setRetreatLoading(false);
      }
    },
    [
      consumeChanges,
      cultivator,
      addToast,
      profile,
      condition,
      progress,
      currency,
      playerSession,
      reloadTasks,
      taskSummary,
    ],
  );

  const handleRetreat = useCallback(async () => {
    if (!cultivator) return;

    const parsedYears = Number(retreatYears || '0');
    if (!Number.isFinite(parsedYears) || parsedYears <= 0) {
      addToast({
        title: '请输入大于 0 的闭关年限。',
        type: 'warning',
      });
      return;
    }

    openQiActionConfirm({
      actionName: '闭关修炼',
      qiCost: getRetreatQiCost(parsedYears),
      confirmLabel: '入定闭关',
      details: (
        <p
          className={
            parsedYears >= remainingLifespan ? 'text-crimson' : undefined
          }
        >
          闭关 {parsedYears} 年，消耗等量寿元。当前余寿 {remainingLifespan} 年。
          {parsedYears >= remainingLifespan
            ? '此次闭关将耗尽寿元，出关后踏入轮回。'
            : ''}
        </p>
      ),
      onConfirm: async () => {
        try {
          const outcome = await streamRetreatAction({
            action: 'cultivate',
            years: parsedYears,
          });

          if (!outcome.ok) {
            throw new Error(getQiErrorMessage(outcome.payload, '闭关失败'));
          }
        } catch (error) {
          addToast({
            title:
              error instanceof Error ? error.message : '闭关失败，请稍后再试',
            type: 'danger',
          });
        }
      },
    });
  }, [
    cultivator,
    openQiActionConfirm,
    addToast,
    streamRetreatAction,
    retreatYears,
    remainingLifespan,
  ]);

  const handleBreakthroughClick = useCallback(() => {
    if (isMajorBreakthrough && majorBreakthroughBlocked) {
      addToast({
        title: tasksLoading
          ? '破境卷宗仍在整理，请稍后再试。'
          : '先完成当前破境任务，再回静室正式冲关。',
        type: 'warning',
      });
      return;
    }

    setShowBreakthroughConfirm(true);
  }, [isMajorBreakthrough, majorBreakthroughBlocked, addToast, tasksLoading]);

  const closeBreakthroughConfirm = useCallback(() => {
    setShowBreakthroughConfirm(false);
  }, []);

  const handleBreakthrough = useCallback(async () => {
    if (!cultivator) return;

    setShowBreakthroughConfirm(false);

    try {
      const outcome = await streamRetreatAction({
        action: 'breakthrough',
      });

      if (!outcome.ok) {
        if (outcome.payload?.errorCode === 'MAJOR_BREAKTHROUGH_TASK_REQUIRED') {
          addToast({
            title:
              typeof outcome.payload.error === 'string'
                ? outcome.payload.error
                : '大境界突破仍需先完成破境任务',
            type: 'warning',
          });
          return;
        }

        throw new Error(getQiErrorMessage(outcome.payload, '突破失败'));
      }
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '突破失败，请稍后再试',
        type: 'danger',
      });
    }
  }, [cultivator, addToast, streamRetreatAction]);

  const closeRetreatResult = useCallback(() => {
    if (retreatResultStreaming || retreatResult?.depleted) {
      return;
    }

    setRetreatResultOpen(false);
    setRetreatResult(null);
    setReincarnateContext(null);
  }, [retreatResult, retreatResultStreaming]);

  const handleGoReincarnate = useCallback(() => {
    if (reincarnateContext && typeof window !== 'undefined') {
      window.sessionStorage.setItem(
        'reincarnateContext',
        JSON.stringify(reincarnateContext),
      );
    }
    navigate('/game/reincarnate');
  }, [navigate, reincarnateContext]);

  return {
    dialogOutlet,
    cultivator,
    isLoading,
    note,
    remainingLifespan,
    cultivationProgress,
    retreatEfficiency,
    breakthroughPreview,
    currentMajorTask,
    isMajorBreakthrough,
    majorBreakthroughBlocked,
    tasksLoading,
    taskError,
    reloadTasks,
    retreatYears,
    handleRetreatYearsChange,
    retreatLoading,
    retreatResult,
    retreatResultOpen,
    retreatResultStreaming,
    celebrationTick,
    showBreakthroughConfirm,
    handleRetreat,
    handleBreakthroughClick,
    handleBreakthrough,
    closeBreakthroughConfirm,
    closeRetreatResult,
    handleGoReincarnate,
  };
}
