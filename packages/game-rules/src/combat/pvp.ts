import type { BattleState, CombatV6VersionStamp, LineupUnit } from '@daoyou/combat-core/types';
import { PVP_FATIGUE } from '@daoyou/game-content/combat/tuning';
import { formatPercentValue, formatRatioPercent } from '../presentation/numbers.js';

/** Frozen into new PvP snapshots; earlier rulesets retain their original recovery. */
export const PVP_FATIGUE_RULESET_VERSION = 'daoyou_rules_v15_pvp';

function hasPvpFatigue(version: CombatV6VersionStamp['rulesetVersion'] | undefined) {
  return version === PVP_FATIGUE_RULESET_VERSION || version === 'daoyou_rules_v14_pvp';
}

export function isPvpLineup(units: readonly LineupUnit[]): boolean {
  return [0, 1].every(side => units.some(unit => unit.side === side && unit.kind === 'player'));
}

export function pvpRecoveryMultiplier(state: {
  round: number;
  versions?: Pick<CombatV6VersionStamp, 'rulesetVersion'>;
}): number {
  if (!hasPvpFatigue(state.versions?.rulesetVersion)) return 1;
  const reduction = Math.min(PVP_FATIGUE.maxReductionPercent,
    Math.max(0, state.round - PVP_FATIGUE.fullRecoveryRounds) * PVP_FATIGUE.reductionPerRoundPercent);
  return (100 - reduction) / 100;
}

export function pvpFatigueNotice(round: number, versions: BattleState['versions']): string | undefined {
  if (!hasPvpFatigue(versions.rulesetVersion)) return undefined;
  const recovery = pvpRecoveryMultiplier({ round, versions });
  const minimum = formatPercentValue(100 - PVP_FATIGUE.maxReductionPercent);
  return recovery === 1
    ? `久战衰减：第 ${PVP_FATIGUE.fullRecoveryRounds + 1} 回合起，每回合少恢复原气血回复量的 ${formatPercentValue(PVP_FATIGUE.reductionPerRoundPercent)}，最低保留 ${minimum}。`
    : `久战衰减：气血回复量为原来的 ${formatRatioPercent(recovery)}，最低保留 ${minimum}。`;
}
