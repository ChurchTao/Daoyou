import type {
  SectBattleTargetSnapshot,
  SectBattleTargetSummary,
} from '@daoyou/game-domain/sects/tasks';
import { SectV6TargetSchema } from '@daoyou/game-domain/combat/challenges';

export function readSectBattleTargetSnapshot(
  executorData: Record<string, unknown>,
): SectBattleTargetSnapshot | undefined {
  const parsed = SectV6TargetSchema.safeParse(executorData.battleTarget);
  return parsed.success ? parsed.data : undefined;
}

export function summarizeSectBattleTarget(
  snapshot: SectBattleTargetSnapshot,
): SectBattleTargetSummary {
  const unitId = snapshot.sourceCultivatorId ?? snapshot.opponent.units[0]?.id;
  const portrait =
    unitId && snapshot.sourceSectId
      ? snapshot.opponent.unitAppearances?.[unitId]?.icon
      : undefined;
  return {
    kind: snapshot.kind,
    name: snapshot.name,
    description: snapshot.description,
    realm: snapshot.realm,
    realmStage: snapshot.realmStage,
    ...(typeof portrait === 'string' && portrait ? { portrait } : {}),
    ...(snapshot.sourceSectId ? { sectId: snapshot.sourceSectId } : {}),
    ...(snapshot.sourceSectName ? { sectName: snapshot.sourceSectName } : {}),
  };
}
