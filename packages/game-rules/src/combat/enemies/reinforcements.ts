import {
  FORMATION_PACK,
  type ReinforcementId,
} from '@daoyou/game-content/combat/formations';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { REINFORCEMENT_TAG } from '@daoyou/game-domain/combat/enemies';
import { assistantPartySize, withAssistants } from '../assistants.js';
import { planReinforcements, scaleCoreAttack } from './formations.js';
import { compileEnemyPreset, rotationPlan } from './generator.js';
import { realmEncounterBudget } from './realm-budget.js';

type TowerScene = Extract<ReinforcementId, `tower${string}`>;
type Scene =
  | Exclude<ReinforcementId, TowerScene>
  | {
      id: TowerScene;
      floor: number;
      referencePhysicalDef: number;
      referenceMagicDef: number;
    };

export function reinforceBattle(
  input: EnemyBattleInput,
  slots: readonly (string | null)[],
  scene?: Scene,
): EnemyBattleInput {
  if (!scene) return input;
  const formation = typeof scene === 'string' ? scene : scene.id;
  const party = assistantPartySize(slots);
  if (party === 1) return input;
  const result = withAssistants(structuredClone(input), slots);
  const core = result.units.filter((u) => u.side === 1 && !u.benched);
  const plan = planReinforcements(formation, party, core.length);
  const level = core[0].level!;
  // 悬赏只按接单时冻结的主敌等级定标，增援和主敌各应用一次。
  if (formation === 'sectBounty') {
    const scale = FORMATION_PACK.sectBountyScale[getLevelRealmStage(level).realm];
    plan.coreHp *= scale.hp;
    plan.hp *= scale.hp;
    plan.coreOutput *= scale.output;
    plan.output *= scale.output;
  }
  const base = realmEncounterBudget(level, { rounds: 1, output: 0 });
  const ref =
    typeof scene === 'string' ? base.physicalAtk : scene.referencePhysicalDef;
  const magicRef =
    typeof scene === 'string' ? base.magicAtk : scene.referenceMagicDef;
  const hpPool = core.reduce((n, u) => n + u.attrs.maxHp!, 0);
  // 只缩放相对参考防御的攻击差，避免直接乘物攻导致无法破防。
  const pressure = core.reduce(
    (n, u) => n + Math.max(0, u.attrs.physicalAtk! - ref),
    0,
  );
  for (const unit of core) {
    unit.attrs.physicalAtk = scaleCoreAttack(
      unit.attrs.physicalAtk!,
      ref,
      plan.coreOutput,
    );
    unit.attrs.magicAtk = scaleCoreAttack(
      unit.attrs.magicAtk!,
      magicRef,
      plan.coreOutput,
    );
    unit.attrs.hp = unit.attrs.maxHp = Math.round(
      unit.attrs.maxHp! * plan.coreHp,
    );
  }
  const { roster, selection } = FORMATION_PACK.reinforcements[formation];
  const offset =
    selection === 'floorRotation' && typeof scene !== 'string'
      ? scene.floor
      : 0;
  const extras = Array.from(
    { length: plan.count },
    (_, i) =>
      FORMATION_PACK.reinforcementTemplates[
        roster[(offset + i) % roster.length]
      ],
  );
  const average = (key: 'hpWeight' | 'attackWeight') =>
    extras.reduce((sum, x) => sum + x[key], 0) / extras.length;
  for (const [i, extra] of extras.entries()) {
    const id = `${formation}.extra.${i}`;
    const hp = Math.max(
      1,
      Math.round((hpPool * plan.hp * extra.hpWeight) / average('hpWeight')),
    );
    const enemy = compileEnemyPreset({
      unitId: id,
      name: extra.name,
      side: 1,
      slot: core.length + i,
      level,
      portrait: extra.portrait,
      attrs: {
        ...base,
        hp,
        maxHp: hp,
        physicalAtk: Math.round(
          ref +
            (pressure * plan.output * extra.attackWeight) /
              average('attackWeight'),
        ),
        speed: Math.round(base.speed * extra.speedMultiplier),
      },
      source: {
        kind: 'character',
        id,
        presetId: formation,
        revision: 'reinforcement-v1',
      },
      plan: rotationPlan([], 'attack', []),
      facts: { tags: [REINFORCEMENT_TAG] },
    });
    result.units.push(enemy.unit);
    result.enemyPlans[id] = enemy.plan;
    result.enemySources[id] = enemy.source;
    (result.unitAppearances ??= {})[id] = enemy.appearance;
  }
  return result;
}
