import { Dialog } from '@app/components/design-system/dialog';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { formatPercentValue, formatRatioPercent } from '@daoyou/game-rules/presentation/numbers';
import { EPIPHANY_EXP_MULTIPLIER } from '@daoyou/game-content/cultivation';
import { InkIdentifyCelebration } from '@app/components/ui';
import type { RetreatResultData } from '@daoyou/contracts/retreat';
import type { BreakthroughResult, CultivationResult } from '@daoyou/game-domain/cultivation';
import {
  getGameConceptLabel,
  getAttributeInfo,
} from '@daoyou/game-content/presentation/concepts';
import type { Attributes } from '@daoyou/game-domain/character';
import { getNextMajorRealm } from '@daoyou/game-rules/consumables/breakthrough';
import { useMemo } from 'react';
import { BreakthroughChanceDetails } from './BreakthroughChanceDetails';
import { buildBreakthroughChancePresentation } from './breakthroughChancePresentation';
import { isSuccessfulBreakthrough } from './retreatStream';

const COMPREHENSION_LABEL = getGameConceptLabel('comprehension_insight');

interface RetreatResultModalProps {
  isOpen: boolean;
  retreatResult: RetreatResultData | null;
  isStreaming: boolean;
  celebrationTick: number;
  onClose: () => void;
  onGoReincarnate: () => void;
  allowAttributeNavigation?: boolean;
}

export function RetreatResultModal({
  isOpen,
  retreatResult,
  isStreaming,
  celebrationTick,
  onClose,
  onGoReincarnate,
  allowAttributeNavigation = true,
}: RetreatResultModalProps) {
  if (!retreatResult) {
    return null;
  }

  const title =
    retreatResult.action === 'breakthrough' ? '冲关回响' : '闭关回响';
  const showStoryPanel = Boolean(
    retreatResult.storyType || retreatResult.story || isStreaming,
  );
  const primaryLabel = isStreaming
    ? '推演中……'
    : retreatResult.depleted
      ? '转世重修 →'
      : '收拢心神';
  const canGoAllocateAttributes =
    !isStreaming &&
    isSuccessfulBreakthrough(retreatResult) &&
    'attributePointReward' in retreatResult.summary &&
    retreatResult.summary.attributePointReward > 0;

  return (
    <>
      <Dialog.Root
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Dialog.Surface
          title={title}
          className="max-w-2xl"
          footer={
            <div className="flex w-full flex-wrap gap-3">
              {canGoAllocateAttributes && allowAttributeNavigation ? (
                <ButtonLink
                  href="/game/cultivator/attributes"
                  variant="secondary"
                  className="w-full sm:w-auto"
                >
                  分配根基属性
                </ButtonLink>
              ) : null}
              <Button
                variant="primary"
                onClick={retreatResult.depleted ? onGoReincarnate : onClose}
                disabled={isStreaming}
                className={
                  canGoAllocateAttributes && allowAttributeNavigation
                    ? 'w-full sm:w-auto'
                    : 'w-full'
                }
              >
                {primaryLabel}
              </Button>
            </div>
          }
        >
          <div className="space-y-5">
            {showStoryPanel ? (
              <div className="border-ink/10 bg-paper-2 border border-dashed p-4 text-sm leading-7 whitespace-pre-line">
                {getStoryText(retreatResult, isStreaming)}
              </div>
            ) : null}

            {retreatResult.action === 'cultivate' ? (
              <CultivationResultContent retreatResult={retreatResult} />
            ) : (
              <BreakthroughResultContent retreatResult={retreatResult} />
            )}
          </div>
        </Dialog.Surface>
      </Dialog.Root>

      {isOpen &&
      celebrationTick > 0 &&
      isSuccessfulBreakthrough(retreatResult) ? (
        <InkIdentifyCelebration key={celebrationTick} variant="basic" />
      ) : null}
    </>
  );
}

function CultivationResultContent({
  retreatResult,
}: {
  retreatResult: RetreatResultData;
}) {
  const summary = retreatResult.summary as CultivationResult['summary'];

  return (
    <div className="border-ink/10 space-y-3 border border-dashed bg-[rgba(255,252,245,0.78)] p-4 text-sm leading-7 dark:bg-paper-2">
      <p className="text-ink text-base font-medium">🌱 修炼有成</p>
      <p>修为增长：+{Number(summary.exp_gained)}</p>
      <p>当前进度：{formatPercentValue(summary.progress)}</p>

      {summary.insight_gained > 0 ? (
        <p>
          {COMPREHENSION_LABEL}：+{summary.insight_gained}
          {summary.epiphany_triggered ? (
            <span className="text-gold ml-1">（顿悟加持）</span>
          ) : null}
        </p>
      ) : null}

      {summary.epiphany_triggered ? (
        <p className="text-gold">顿悟使本次修为收益提高 {formatRatioPercent(EPIPHANY_EXP_MULTIPLIER - 1)}，并获得额外感悟。</p>
      ) : null}

      {summary.bottleneck_entered ? (
        <p className="text-wood">
          ⚠️ 已入瓶颈期，闭关效率降低。建议通过副本、战斗等方式寻求突破。
        </p>
      ) : null}
    </div>
  );
}

function BreakthroughResultContent({
  retreatResult,
}: {
  retreatResult: RetreatResultData;
}) {
  const summary = retreatResult.summary as BreakthroughResult['summary'];
  const chancePresentation = buildBreakthroughChancePresentation({
    modifiers: summary.modifiers,
    finalChance: summary.chance,
  });
  const realmChangeText =
    summary.success && summary.toRealm && summary.toStage
      ? `${summary.fromRealm}${summary.fromStage} → ${summary.toRealm}${summary.toStage}`
      : '';
  const majorGateReady =
    summary.success &&
    summary.toStage === '圆满' &&
    Boolean(summary.toRealm && getNextMajorRealm(summary.toRealm));

  const attributeGrowthText = useMemo(() => {
    if (!summary.attributeGrowth) return '';

    const mapping: Array<{ key: keyof Attributes; label: string }> = [
      { key: 'vitality', label: getAttributeInfo('vitality').label },
      { key: 'spirit', label: getAttributeInfo('spirit').label },
      { key: 'speed', label: getAttributeInfo('speed').label },
      { key: 'willpower', label: getAttributeInfo('willpower').label },
    ];

    return mapping
      .map(({ key, label }) => {
        const gain = summary.attributeGrowth[key];
        return gain ? `${label}+${gain}` : null;
      })
      .filter(Boolean)
      .join('，');
  }, [summary.attributeGrowth]);

  return (
    <div className="border-ink/10 space-y-3 border border-dashed bg-[rgba(255,252,245,0.78)] p-4 text-sm leading-7 dark:bg-paper-2">
      <p className="text-ink text-base font-medium">
        {summary.success ? '🌅 突破成功！' : '☁️ 冲关失败'}
      </p>

      <div className="border-teal/25 bg-paper-2 space-y-3 border border-dashed p-3">
        <p className="text-teal font-medium">【本次成功率推演】</p>
        <BreakthroughChanceDetails presentation={chancePresentation} />
      </div>

      {realmChangeText ? <p>境界突破：{realmChangeText}</p> : null}
      {majorGateReady ? (
        <p>破境卷宗已送达。先按卷宗备妥，再回静室正式冲关。</p>
      ) : null}

      {'naturalAttributeGrowth' in summary &&
      summary.naturalAttributeGrowth > 0 ? (
        <p>自然成长：六维各 +{summary.naturalAttributeGrowth}</p>
      ) : null}

      {summary.attributePointReward > 0 ? (
        <p>根基收益：获得 {summary.attributePointReward} 点可分配属性点</p>
      ) : !('naturalAttributeGrowth' in summary) && attributeGrowthText ? (
        <p>属性收获：{attributeGrowthText}</p>
      ) : null}

      {summary.lifespanGained > 0 ? (
        <p>寿元增加：+{summary.lifespanGained} 年</p>
      ) : null}

      {!summary.success ? (
        <div className="border-wood/35 bg-bgpaper mt-1 space-y-2 border border-dashed p-3">
          <p className="text-wood font-medium">【道途坎坷，受创不轻】</p>

          {summary.exp_lost ? (
            <p className="text-wood">
              修为损失：-{summary.exp_lost} 点
              <span className="ml-1 text-xs opacity-80">
                （冲关失败，法力涣散）
              </span>
            </p>
          ) : null}

          {summary.insight_change && summary.insight_change < 0 ? (
            <p className="text-wood">
              道行感悟：{summary.insight_change}
              <span className="ml-1 text-xs opacity-80">
                （未能破关，心生迷惘）
              </span>
            </p>
          ) : null}

          {summary.inner_demon_triggered ? (
            <p className="text-crimson font-medium">
              ⚠️ 屡战屡败，已生心魔！下次突破成功率将降低
              <span className="ml-1 text-xs opacity-80">
                （可通过副本、战斗等历练消除）
              </span>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function getStoryText(
  retreatResult: RetreatResultData,
  isStreaming: boolean,
): string {
  if (retreatResult.story) {
    return retreatResult.story;
  }

  if (isStreaming) {
    return '正在生成闭关故事……';
  }

  return '本次闭关已结算，故事暂未生成。';
}
