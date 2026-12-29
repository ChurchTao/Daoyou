import {
  REALM_STAGE_VALUES,
  REALM_VALUES,
  type RealmStage,
  type RealmType,
} from '@daoyou/constants/realms';
import { DUNGEON_ENEMY_PACK } from '@daoyou/game-content/combat/dungeon';
import type { DungeonTemplate } from '@daoyou/game-domain/combat/challenges';
import type { DungeonDifficultyTier } from '@daoyou/game-domain/dungeon';

export interface DungeonBudgetInput {
  realm: RealmType;
  stage: RealmStage;
  tier: DungeonDifficultyTier;
  template: DungeonTemplate;
  partySize?: number;
}

function feel(scale: number, intensity: number) {
  return 1 + (scale - 1) * intensity;
}

/** 整场预算。精英按模板人数平分气血和攻击超出参照防御的部分，双防不拆。 */
function budgetAt(input: DungeonBudgetInput) {
  const baseline = DUNGEON_ENEMY_PACK.baselines[input.realm];
  const intensity = DUNGEON_ENEMY_PACK.intensity[input.realm];
  if (!baseline || intensity === undefined) throw new Error('云游境界无效');
  const kind = DUNGEON_ENEMY_PACK.kinds[input.template];
  const count = kind.count;
  const stage = DUNGEON_ENEMY_PACK.stages[input.stage];
  const tier = DUNGEON_ENEMY_PACK.tiers[input.tier];
  // 探秘双卫与结案对决在平分和阶段限幅前调整整场预算，随从按同一基准取份额。
  const partySize = input.partySize ?? 1;
  const pressure =
    partySize > 1 && input.template !== 'normal'
      ? DUNGEON_ENEMY_PACK.assisted[input.tier]
      : undefined;
  const hpScale =
    feel(stage, intensity) *
    feel(tier, intensity) *
    feel(kind.hp, intensity) *
    (pressure?.hp ?? 1);
  const outputScale =
    feel(stage, intensity) *
    feel(tier, intensity) *
    feel(kind.output, intensity) *
    // 一助、双助、三助分别承担额外输出的 50%、75%、100%。
    feel(pressure?.output ?? 1, partySize / 4);
  const defenseScale = feel(
    stage,
    intensity * DUNGEON_ENEMY_PACK.defenseWeight,
  );
  const maxHp = Math.max(1, Math.round((baseline.maxHp * hpScale) / count));
  return {
    maxHp,
    physicalAtk: Math.max(
      1,
      Math.round(
        baseline.referencePhysicalDef +
          ((baseline.physicalAtk - baseline.referencePhysicalDef) *
            outputScale) /
            count,
      ),
    ),
    magicAtk: Math.max(
      1,
      Math.round(
        baseline.referenceMagicDef +
          ((baseline.magicAtk - baseline.referenceMagicDef) * outputScale) /
            count,
      ),
    ),
    physicalDef: Math.max(1, Math.round(baseline.physicalDef * defenseScale)),
    magicDef: Math.max(1, Math.round(baseline.magicDef * defenseScale)),
    speed: baseline.speed,
    hit: baseline.hit,
    dodge: baseline.dodge,
  };
}

// A stage may spend at most its share of the distance to the adjacent mid-realm
// anchor. This preserves both the authored local scaling and increasing difficulty.
export function dungeonEncounterBudget(input: DungeonBudgetInput) {
  const scaled = budgetAt(input);
  const steps =
    REALM_STAGE_VALUES.indexOf(input.stage) -
    REALM_STAGE_VALUES.indexOf('中期');
  if (steps === 0) return scaled;
  const neighbor =
    REALM_VALUES[REALM_VALUES.indexOf(input.realm) + Math.sign(steps)];
  if (!neighbor) return scaled;
  const current = budgetAt({ ...input, stage: '中期' });
  const adjacent = budgetAt({ ...input, realm: neighbor, stage: '中期' });
  for (const key of [
    'maxHp',
    'physicalAtk',
    'magicAtk',
    'physicalDef',
    'magicDef',
  ] as const) {
    const distance =
      (Math.abs(adjacent[key] - current[key]) * Math.abs(steps)) /
      REALM_STAGE_VALUES.length;
    const change = Math.min(
      Math.abs(scaled[key] - current[key]),
      Math.round(distance),
    );
    scaled[key] = current[key] + Math.sign(steps) * change;
  }
  return scaled;
}
