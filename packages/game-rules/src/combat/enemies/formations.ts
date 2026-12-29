import {
  FORMATION_PACK,
  MAX_FORMATION_SIZE,
  type FormationId,
  type ReinforcementId,
} from '@daoyou/game-content/combat/formations';
import {
  REINFORCEMENT_TAG,
  type CompiledEnemy,
} from '@daoyou/game-domain/combat/enemies';
import { assembleEnemies } from './generator.js';

type Budget =
  | (typeof FORMATION_PACK.formations)[FormationId]
  | (typeof FORMATION_PACK.reinforcements)[ReinforcementId];

/** 以独行整场为基准。缺位只折给原核心，绝不再次放大到现有随从。 */
function partyBudget(def: Budget, partySize: number, coreCount: number) {
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 4)
    throw new Error('参战修士人数无效');
  if (
    !Number.isInteger(coreCount) ||
    coreCount < 1 ||
    coreCount > MAX_FORMATION_SIZE ||
    ('coreCount' in def &&
      def.coreCount !== null &&
      def.coreCount !== coreCount)
  )
    throw new Error('阵型核心人数不符');
  if (partySize === 1)
    return { count: 0, coreHp: 1, coreOutput: 1, hp: 0, output: 0 };
  const i = partySize - 2;
  const requested = def.add?.count[i] ?? 0;
  const count = Math.min(requested, MAX_FORMATION_SIZE - coreCount);
  const missing = requested - count;
  const hp = def.add?.hp[i] ?? 0;
  const output = def.add?.output[i] ?? 0;
  return {
    count,
    hp,
    output,
    coreHp:
      def.coreHp[i] + missing * hp * FORMATION_PACK.missingReinforcementHpRatio,
    coreOutput:
      def.coreOutput[i] +
      missing * output * FORMATION_PACK.missingReinforcementOutputRatio,
  };
}

// 只放大可造成伤害的正差额。未达到参考防御的核心不会因增援反而降攻。
export function scaleCoreAttack(
  attack: number,
  reference: number,
  factor: number,
) {
  return Math.round(attack + Math.max(0, attack - reference) * (factor - 1));
}

export function planFormation(
  id: FormationId,
  partySize: number,
  coreCount: number,
) {
  const def = FORMATION_PACK.formations[id];
  const { count, coreHp, coreOutput, hp, output } = partyBudget(
    def,
    partySize,
    coreCount,
  );
  const additions = Array.from({ length: count }, (_, index) => ({
    slot: coreCount + index,
    key: `extra.${index}`,
    hp,
    output,
  }));
  return {
    size: coreCount + count,
    coreHp,
    coreOutput,
    additions,
    limits: def.limits,
  };
}

/** 新增的行动位只承载普攻，不复制核心的场地被动、封印、治疗或召唤。 */
export function assembleFormation(
  plan: ReturnType<typeof planFormation>,
  core: CompiledEnemy[],
  additions: CompiledEnemy[],
) {
  if (additions.length !== plan.additions.length)
    throw new Error('随从人数不符');
  const extras = additions.map((enemy, index) => {
    if (
      enemy.unit.slot !== plan.additions[index].slot ||
      enemy.unit.passives?.length ||
      enemy.plan.actions.some(
        (a) => a.skill || a.defend || a.target.side !== 'enemy',
      )
    )
      throw new Error('随从行动不符合阵型约束');
    return {
      ...enemy,
      unit: {
        ...enemy.unit,
        tags: [...(enemy.unit.tags ?? []), REINFORCEMENT_TAG],
      },
    };
  });
  const { seal, heal, revive } = plan.limits;
  return assembleEnemies([...core, ...extras], {
    size: plan.size,
    maxWithSkillTag: { seal },
    maxWithEffect: { heal, revive },
  });
}

/** 已经冻结的敌阵只追加普通随从，原站位及行动计划不变。 */
export function planReinforcements(
  id: ReinforcementId,
  partySize: number,
  coreCount: number,
) {
  return partyBudget(FORMATION_PACK.reinforcements[id], partySize, coreCount);
}
