import { Notice } from '@app/components/design-system/notice';
import { Card } from '@app/components/design-system/card';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Toast } from '@app/components/design-system/toast';
import { Button } from '@app/components/design-system/button';
import { useCultivatorDisplayProjection } from '@app/components/feature/cultivator/useCultivatorDisplayProjection';
import {
  GameSceneFrame,
  GameSceneLoading,
  GameSceneSection,
} from '@app/components/game-shell';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import {
  useCultivatorCurrency,
  useCultivatorProgress,
} from '@app/lib/resources/player';
import { useStory } from '@app/lib/story/useStory';
import type { StoryView } from '@daoyou/game-domain/story';
import {
  evaluateFateContext,
  getInnSpiritStoneMultiplier,
} from '@daoyou/game-rules/character/fates';
import {
  calculateInnRecoveryLossRange,
  calculateInnRecoverySpiritStoneCost,
  isConditionStatusActive,
} from '@daoyou/game-rules/condition';
import { storyArrivalHref } from '@daoyou/game-rules/story';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

type InnRecoveryResponse = {
  success: boolean;
  data?: {
    spiritStoneCost: number;
    cultivationLossPercent: number;
    cultivationLossAmount: number;
    clearedStatusCount: number;
  };
  error?: string;
};

export default function InnRecoveryPage() {
  const projection = useCultivatorDisplayProjection();
  const progress = useCultivatorProgress();
  const currency = useCultivatorCurrency();
  const cultivator =
    projection.data && progress.data && currency.data
      ? {
          ...projection.data.cultivator,
          cultivation_progress: progress.data,
          spirit_stones: currency.data.spiritStones,
        }
      : null;
  const display = projection.data?.display ?? null;
  const isLoading = projection.loading || progress.loading || currency.loading;
  const { mutate } = useResourceMutation();
  const [infoDialog] = useState(() => Dialog.createHandle<ReactNode>());
  const { add: addToast } = Toast.useToastManager();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { story } = useStory();
  const navigate = useNavigate();

  const state = cultivator
    ? (() => {
        const fateContext = evaluateFateContext(
          cultivator.pre_heaven_fates ?? [],
        );
        const spiritStoneCost = calculateInnRecoverySpiritStoneCost(
          cultivator.realm,
          getInnSpiritStoneMultiplier(fateContext),
        );

        const hp = display?.resources.hp;
        const mp = display?.resources.mp;
        const maxHp = Math.max(1, Math.floor(hp?.max ?? 1));
        const maxMp = Math.max(1, Math.floor(mp?.max ?? 1));
        const currentHp = Math.max(0, Math.floor(hp?.current ?? maxHp));
        const currentMp = Math.max(0, Math.floor(mp?.current ?? maxMp));
        const activeStatusCount = (cultivator.condition?.statuses ?? []).filter(
          (status) =>
            isConditionStatusActive(status, projection.data?.now ?? new Date()),
        ).length;
        const cultivationLossRange = calculateInnRecoveryLossRange(
          cultivator.cultivation_progress?.cultivation_exp ?? 0,
          fateContext.innCultivationLossMultiplier,
        );

        return {
          spiritStoneCost,
          maxHp,
          maxMp,
          currentHp,
          currentMp,
          activeStatusCount,
          cultivationLossRange,
        };
      })()
    : null;

  if (isLoading && !cultivator) {
    return (
      <>
        <GameSceneLoading message="正在查看灵眼之泉……" />
        <Dialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </Dialog.Root>
      </>
    );
  }

  if (!cultivator || !state) {
    return (
      <>
        <GameSceneFrame
          variant="lite"
          title="灵眼之泉"
          description="需先踏入仙途，方能引泉中灵息温养道体。"
        >
          <Notice>当前没有活跃角色，暂时无法借灵泉疗伤。</Notice>
        </GameSceneFrame>
        <Dialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </Dialog.Root>
      </>
    );
  }

  const needsRecovery =
    state.currentHp < state.maxHp ||
    state.currentMp < state.maxMp ||
    state.activeStatusCount > 0;
  const hasEnoughSpiritStones =
    cultivator.spirit_stones >= state.spiritStoneCost;
  const canConfirmRecovery =
    needsRecovery && hasEnoughSpiritStones && !isSubmitting;
  const onRecoveryBeat =
    story?.chapterId === 'mine-baishui-recovery' && story.beatId === 'recover';
  const reflection =
    story?.chapterId === 'mine-baishui-recovery' && story.beatId === 'reflect'
      ? story
      : null;

  const continueRecoveredStory = async () => {
    setIsSubmitting(true);
    try {
      const view = await mutate<StoryView>(
        apiFetch('/api/story/guides/baishui-spring/complete', {
          method: 'POST',
        }),
      );
      if (view.beatId !== 'recover') navigate(storyArrivalHref(view));
      else addToast({ title: '气息还没有完全恢复。', type: 'danger' });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '没能续接主线',
        type: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecovery = async () => {
    setIsSubmitting(true);
    try {
      const result = await mutate<NonNullable<InnRecoveryResponse['data']>>(
        apiFetch('/api/cultivator/inn-recovery', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
      );

      const recoveryMessage =
        result.cultivationLossAmount > 0
          ? `已在灵眼之泉疗伤，修为折损 ${result.cultivationLossAmount} 点。`
          : '已在灵眼之泉疗伤。';

      addToast({
        title: recoveryMessage,
        type: 'success',
      });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '灵泉疗伤失败',
        type: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const openRecoveryConfirm = () => {
    if (!canConfirmRecovery) return;

    const cultivationLossHint =
      state.cultivationLossRange.max > 0
        ? state.cultivationLossRange.min === state.cultivationLossRange.max
          ? `代价是折去你当前修为 ${state.cultivationLossRange.max} 点。`
          : `代价是折去你当前修为 ${state.cultivationLossRange.min}-${state.cultivationLossRange.max} 点。`
        : null;

    infoDialog.openWithPayload(
      <Dialog.Surface
        title={'要引泉疗伤吗？'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </Dialog.Close>
            {(
              <>
                付 <SpiritStones amount={state.spiritStoneCost} />
                引泉
              </>
            ) != null && (
              <DialogSubmit
                action={handleRecovery}
                onComplete={() => infoDialog.close()}
              >
                {
                  <>
                    付 <SpiritStones amount={state.spiritStoneCost} />
                    引泉
                  </>
                }
              </DialogSubmit>
            )}
          </DialogActions>
        }
      >
        {
          <div className="space-y-2 text-sm leading-7">
            <p>
              洞府法阵会消耗 <SpiritStones amount={state.spiritStoneCost} />
              ，引灵眼泉息入体。
            </p>
            <p>
              泉息周转之后，你的气血与法力都会恢复，身上所有状态也会一并散去。
            </p>
            {cultivationLossHint ? <p>{cultivationLossHint}</p> : null}
            <p>丹毒不会被灵泉化开，若有余毒，仍需另寻办法。</p>
          </div>
        }
      </Dialog.Surface>,
    );
  };

  return (
    <>
      <GameSceneFrame
        variant="lite"
        title="灵眼之泉"
        description="洞府深处泉眼含灵，泉雾沿石脉缓缓流转。若以灵石催动阵纹，便可借泉息温养伤势、稳住乱掉的气机。"
      >
        <GameSceneSection>
          <Card variant="elevated" padding="lg" className="space-y-5">
            <div className="text-ink space-y-3 text-sm leading-7">
              <p>
                石室内泉声极轻，灵雾贴着池沿升起，落在经脉间有细微凉意。你只需将灵石嵌入阵槽，泉眼便会牵引洞府灵气回护周身。
              </p>
              <p>
                借泉息静养后，气血与法力会一并回满，缠身的杂乱状态也会散去。只是丹毒沉在药性深处，灵眼之泉暂时化不开。
              </p>
            </div>

            {!needsRecovery ? (
              <Notice tone="warning">
                你此刻气息尚稳。若只是想散去丹毒，灵眼之泉暂时帮不上忙。
              </Notice>
            ) : null}

            {needsRecovery && !hasEnoughSpiritStones ? (
              <Notice tone="warning">
                阵槽灵光一闪即灭。你手头的灵石还不够催动这眼灵泉。
              </Notice>
            ) : null}

            <div
              className="flex flex-wrap items-center gap-3"
              data-guide="spring.recovery"
            >
              {reflection ? (
                <Button
                  variant="primary"
                  onClick={() => navigate(storyArrivalHref(reflection))}
                >
                  在泉边歇一会儿
                </Button>
              ) : onRecoveryBeat && !needsRecovery ? (
                <Button
                  variant="primary"
                  onClick={continueRecoveredStory}
                  loading={isSubmitting}
                >
                  继续主线
                </Button>
              ) : (
                <>
                  <Button
                    variant="primary"
                    onClick={openRecoveryConfirm}
                    disabled={!canConfirmRecovery}
                    loading={isSubmitting}
                    loadingLabel="调息中……"
                  >
                    引泉疗伤
                  </Button>
                  <span className="text-ink-secondary text-sm">
                    若要静养伤势，向阵槽投入灵石即可。
                  </span>
                </>
              )}
            </div>
          </Card>
        </GameSceneSection>
      </GameSceneFrame>
      <Dialog.Root handle={infoDialog}>{({ payload }) => payload}</Dialog.Root>
    </>
  );
}
