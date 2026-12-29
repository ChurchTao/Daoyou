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

/** 原编队为不可拆核心。用独行锚点还原四人参考气血，入场时只取一次人数系数。 */
export function planFormation(
  id: FormationId,
  partySize: number,
  coreCount: number,
) {
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 4)
    throw new Error('参战修士人数无效');
  const { profiles, formations } = FORMATION_PACK;
  const def = formations[id];
  if (
    !Number.isInteger(coreCount) ||
    coreCount < 1 ||
    coreCount > MAX_FORMATION_SIZE ||
    (def.size && def.size[0] !== coreCount)
  )
    throw new Error(`${id} 核心人数不符`);
  const size = def.size?.[partySize - 1] ?? coreCount;
  const curve = profiles[def.core];
  const coreHp = curve[partySize - 1] / curve[0];
  const additions = Array.from({ length: size - coreCount }, (_, index) => {
    const add = def.add!;
    return {
      slot: coreCount + index,
      key: `extra.${index}`,
      hp: add.hp * profiles[add.profile][partySize - 1],
      output: add.output,
    };
  });
  return { size, coreHp, additions, limits: def.limits };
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
  const config = FORMATION_PACK.reinforcements[id];
  const i = partySize - 2;
  if (!config || !Number.isInteger(i) || i < 0 || i > 2 || coreCount < 1)
    throw new Error('增援阵型无效');
  const count = Math.min(
    config.count[i],
    Math.max(0, MAX_FORMATION_SIZE - coreCount),
  );
  return {
    count,
    coreHp:
      config.coreHp[i] +
      (config.count[i] - count) *
        config.hp[i] *
        FORMATION_PACK.missingReinforcementHpRatio,
    hp: config.hp[i],
    output: config.output[i],
  };
}
