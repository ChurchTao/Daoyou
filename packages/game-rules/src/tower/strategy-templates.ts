import {
  type TowerFormationId,
  type TowerFloorStrategy,
} from '@daoyou/game-domain/tower';
import {
  TOWER_FORMATIONS,
  TOWER_CATALOG,
  TOWER_GENERATION as generation,
} from '@daoyou/game-content/tower';
import { resolveTowerFloorKind } from './helpers.js';
import type { TowerWeek } from './weekly.js';
import { validateTowerFloorStrategy } from './strategy.js';

function recipe(
  floor: number,
  formationId: string,
  archetype: string,
  behaviorId: string,
  traits: string[],
  late: boolean,
): TowerFloorStrategy {
  const formation = TOWER_FORMATIONS[formationId as TowerFormationId];
  if (!formation) throw new Error('幻境生成阵容引用无效');
  const kind = resolveTowerFloorKind(floor);
  const result: TowerFloorStrategy = {
    floor,
    kind,
    budget: { hpScale: formation.hpScale },
    enemies: formation.roles.map((role, slot) => {
      const member = generation.roles[role];
      if (!member) throw new Error('幻境生成角色引用无效');
      const ids = member.traits ?? [
        ...traits,
        ...(role === 'leader' ? generation.kindTraits[kind] : []),
      ];
      return {
        id: `enemy.${slot}`,
        role: member.archetype ? 'support' : (role as 'leader' | 'striker'),
        archetype: member.archetype ?? archetype,
        behaviorId:
          (late ? member.lateBehavior : member.behavior) ?? behaviorId,
        traits: ids.map((id) =>
          TOWER_CATALOG.traits[id].relation
            ? { id, targetEnemyId: 'enemy.0' }
            : { id },
        ),
        budgetShare: {
          hp: formation.hpShares[slot],
          output: formation.outputShares[slot],
        },
      };
    }),
  };
  validateTowerFloorStrategy(result);
  return result;
}
/** Publish practice floors, a preview of one threat, and the full key encounter. */
export function expandTowerFloor(
  week: TowerWeek,
  floor: number,
): TowerFloorStrategy {
  const ordinary = generation.normalFloors[floor];
  if (ordinary) {
    return recipe(
      floor,
      ordinary.formation,
      ordinary.archetype,
      ordinary.behavior,
      generation.behaviorTraits[ordinary.behavior] ?? [],
      false,
    );
  }
  const leadIn = generation.leadIns[floor];
  const row = week.floors.find(
    (entry) => entry.floor === (leadIn?.source ?? floor),
  );
  const combo = generation.combinations.find(
    (c) => c.id === row?.combinationId,
  );
  if (!row?.formationId || !combo) throw new Error('幻境关键层缺少配置');
  if (leadIn) {
    const preview =
      generation.preludes[leadIn.mode === 'leader' ? 'solo' : row.formationId];
    const behavior =
      preview.behavior === 'source' ? combo.behavior : preview.behavior;
    return recipe(
      floor,
      preview.formation,
      preview.archetype ?? combo.archetype,
      behavior,
      generation.behaviorTraits[behavior] ?? [],
      false,
    );
  }
  const late = generation.lateFloors.includes(floor);
  return recipe(
    floor,
    row.formationId,
    combo.archetype,
    late ? combo.lateBehavior : combo.behavior,
    combo.traits,
    late,
  );
}
export function expandTowerWeek(week: TowerWeek): TowerFloorStrategy[] {
  return Array.from({ length: 20 }, (_, i) => expandTowerFloor(week, i + 1));
}
