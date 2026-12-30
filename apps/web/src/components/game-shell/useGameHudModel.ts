import { useCultivatorDisplayProjection } from '@app/components/feature/cultivator/useCultivatorDisplayProjection';
import {
  useCultivatorCurrency,
  useCultivatorProgress,
  useUnreadMailCount,
} from '@app/lib/resources/player';
import { type CultivatorDisplayInput, type CultivatorDisplaySnapshot } from '@daoyou/game-domain/character';
import type { Cultivator } from '@daoyou/game-domain/character';
import {
  BOTTLENECK_THRESHOLD,
  COMPREHENSION_INSIGHT_CAP,
} from '@daoyou/game-content/cultivation';
import {
  getGameConceptLabel,
  getResourceLabel,
  getResourceText,
} from '@daoyou/game-content/presentation/concepts';
import type { CultivatorPortraitRef } from '@daoyou/contracts/player/avatar';
import { RealmType } from '@daoyou/constants/realms';

export interface GameHudMetric {
  key: 'hp' | 'mp' | 'cultivation' | 'insight';
  label: string;
  display: string;
  percent: number;
  tone: 'hp' | 'mp' | 'progress' | 'insight';
}

export interface GameHudCultivationProgress {
  current: number;
  cap: number;
  remaining: number;
  overflow: number;
  percent: number;
  insight: number;
  bottleneckState: boolean;
  innerDemon: boolean;
  deviationRisk: number;
  breakthroughFailures: number;
}

export interface GameHudSnapshot extends CultivatorPortraitRef {
  cultivatorId: string;
  name: string;
  realm: RealmType;
  realmStage: string;
  title: string | null;
  spiritStones: number;
  reputation: number;
  unreadMailCount: number;
  hasUnallocatedAttributePoints: boolean;
  cultivationProgress: GameHudCultivationProgress;
  metrics: GameHudMetric[];
}

type HudCultivatorView = CultivatorDisplayInput &
  CultivatorPortraitRef &
  Pick<
    Cultivator,
    | 'title'
    | 'unallocated_attribute_points'
    | 'cultivation_progress'
    | 'spirit_stones'
    | 'reputation'
  >;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function formatHudResourceValue(value: number): string {
  if (value > 9999) {
    return `${(value / 10000).toFixed(2).replace(/\.?0+$/, '')}万`;
  }

  return String(value);
}

function formatHudResourcePair(current: number, max: number): string {
  return `${formatHudResourceValue(current)}/${formatHudResourceValue(max)}`;
}

export function buildGameHudSnapshot(input: {
  cultivator: HudCultivatorView | null;
  display: CultivatorDisplaySnapshot | null;
  unreadMailCount: number;
}): GameHudSnapshot | null {
  const { cultivator, display, unreadMailCount } = input;
  if (!cultivator) return null;

  const hp = display?.resources.hp;
  const mp = display?.resources.mp;
  const maxHp = Math.max(1, Math.floor(hp?.max ?? 1));
  const maxMp = Math.max(1, Math.floor(mp?.max ?? 1));
  const currentHp = Math.max(0, Math.floor(hp?.current ?? maxHp));
  const currentMp = Math.max(0, Math.floor(mp?.current ?? maxMp));

  const cultivationExp = cultivator.cultivation_progress?.cultivation_exp ?? 0;
  const cultivationCap = Math.max(
    1,
    cultivator.cultivation_progress?.exp_cap ?? 100,
  );
  const cultivationPercent = Math.round(
    Math.max(0, (cultivationExp / cultivationCap) * 100),
  );
  const insight = Math.round(
    clamp(
      cultivator.cultivation_progress?.comprehension_insight ?? 0,
      0,
      COMPREHENSION_INSIGHT_CAP,
    ),
  );

  return {
    cultivatorId: cultivator.id ?? '',
    name: cultivator.name,
    avatarId: cultivator.avatarId,
    gender: cultivator.gender,
    realm: cultivator.realm,
    realmStage: cultivator.realm_stage,
    title: cultivator.title ?? null,
    spiritStones: cultivator.spirit_stones,
    reputation: cultivator.reputation ?? 0,
    unreadMailCount,
    hasUnallocatedAttributePoints:
      (cultivator.unallocated_attribute_points ?? 0) > 0,
    cultivationProgress: {
      current: cultivationExp,
      cap: cultivationCap,
      remaining: Math.max(0, cultivationCap - cultivationExp),
      overflow: Math.max(0, cultivationExp - cultivationCap),
      percent: cultivationPercent,
      insight,
      bottleneckState:
        (cultivationExp / cultivationCap) * 100 >= BOTTLENECK_THRESHOLD,
      innerDemon: cultivator.cultivation_progress?.inner_demon ?? false,
      deviationRisk: Math.round(
        clamp(cultivator.cultivation_progress?.deviation_risk ?? 0, 0, 100),
      ),
      breakthroughFailures:
        cultivator.cultivation_progress?.breakthrough_failures ?? 0,
    },
    metrics: [
      {
        key: 'hp',
        label: getResourceLabel('hp'),
        display: formatHudResourcePair(currentHp, maxHp),
        percent: Math.round(clamp(hp?.percent ?? 100, 0, 100)),
        tone: 'hp',
      },
      {
        key: 'mp',
        label: getResourceLabel('mp'),
        display: formatHudResourcePair(currentMp, maxMp),
        percent: Math.round(clamp(mp?.percent ?? 100, 0, 100)),
        tone: 'mp',
      },
      {
        key: 'cultivation',
        label: getResourceText('cultivation_exp'),
        display: formatHudResourcePair(cultivationExp, cultivationCap),
        percent: cultivationPercent,
        tone: 'progress',
      },
      {
        key: 'insight',
        label: getGameConceptLabel('comprehension_insight'),
        display: `${insight}/${COMPREHENSION_INSIGHT_CAP}`,
        percent: (insight / COMPREHENSION_INSIGHT_CAP) * 100,
        tone: 'insight',
      },
    ],
  };
}

export function useGameHudModel() {
  const projection = useCultivatorDisplayProjection();
  const progress = useCultivatorProgress();
  const currency = useCultivatorCurrency();
  const cultivator: HudCultivatorView | null =
    projection.data && progress.data && currency.data
      ? {
          ...projection.data.cultivator,
          cultivation_progress: progress.data,
          spirit_stones: currency.data.spiritStones,
          reputation: currency.data.reputation,
        }
      : null;
  const unreadMailCount = useUnreadMailCount();

  return unreadMailCount === undefined
    ? null
    : buildGameHudSnapshot({
        cultivator,
        display: projection.data?.display ?? null,
        unreadMailCount,
      });
}
