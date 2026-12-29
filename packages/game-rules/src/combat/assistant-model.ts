import type { SkillDef } from '@daoyou/combat-core/types';
import type { RealmType } from '@daoyou/constants/realms';
import { ASSISTANT_GROWTH } from '@daoyou/game-content/combat/assistant-growth';
import {
  assistantStatusDefs,
  loadAssistantModel,
} from '@daoyou/game-content/combat/assistant-model';
import { freezeAutoV2, type AutoRuleV2 } from '@daoyou/game-domain/combat/auto';
import {
  getLevelRealmStage,
  getRealmStageLevel,
} from '@daoyou/game-domain/progression';
import { bodyCultivationBenefits } from '../body-cultivation/benefits.js';
import { getBodyCultivationLevelCapByCultivationRealm } from '../body-cultivation/config.js';
import { autoCatalogV2, validateAutoPolicyV2 } from './auto-v2-catalog.js';
import { characterBattleSkills } from './projection/character-battle-skills.js';

// 后期即使玩家炼体上限不变，助战也随大境界继续成长。
const ASSISTANT_TRAINING_LEVEL: Record<RealmType, number> = {
  炼气: 5,
  筑基: 7,
  金丹: 11,
  元婴: 15,
  化神: 22,
  炼虚: 28,
  合体: 34,
  大乘: 40,
  渡劫: 45,
};

export function assistantPanel(
  actorLevel: number,
  profile: keyof typeof ASSISTANT_GROWTH,
) {
  if (!Number.isSafeInteger(actorLevel) || actorLevel < 1)
    throw new Error('助战等级须为正的安全整数');
  const { realm, stage } = getLevelRealmStage(actorLevel);
  const level = getRealmStageLevel(realm, stage);
  const row = ASSISTANT_GROWTH[profile]?.[level];
  if (!row) throw new Error(`助战成长档不存在 ${profile} ${level}`);

  const training = Math.min(
    ASSISTANT_TRAINING_LEVEL[realm],
    getBodyCultivationLevelCapByCultivationRealm(realm),
  );
  const benefits = bodyCultivationBenefits(
    {
      skin: training,
      sinew_bone: training,
      organs: training,
      qi_blood: training,
      primordial_spirit: training,
    },
    row.maxHp,
  );
  const maxHp = row.maxHp + benefits.maxHpBonus;
  return {
    level,
    attrs: {
      ...row,
      maxHp,
      hp: maxHp,
      mp: row.maxMp,
      healPower: row.healPower + benefits.healPowerBonus,
      attackCultivate: benefits.attackCultivate,
      defenseCultivate: benefits.defenseCultivate,
      spellCultivate: benefits.spellCultivate,
      resistSpellCultivate: benefits.resistSpellCultivate,
    },
  };
}

function policy(rules: AutoRuleV2[]) {
  return {
    mode: 'custom' as const,
    rules,
    permissions: {},
    fallback: { type: 'attack' as const },
  };
}

type Model = ReturnType<typeof loadAssistantModel>;

// 投影等级已经对齐到小境界。金丹起每个大境界增加 1 个目标，最终受招式上限约束。
function capacity(skill: SkillDef, level: number) {
  return Math.min(
    Number(skill.targeting.count ?? 1),
    Math.max(2, Math.ceil(level / 20)),
  );
}
function mpRate(skill: SkillDef) {
  return typeof skill.costMp === 'string'
    ? Number(skill.costMp.split(' ')[0])
    : (skill.costMp ?? 0);
}
function projectSkill(
  skill: SkillDef,
  growth: Model['growth'][string] | undefined,
  level: number,
) {
  const count = capacity(skill, level);
  const first = skill.effects[0];
  const coefficient = growth?.coefficients?.[count - 2];
  const effects =
    coefficient === undefined
      ? skill.effects
      : skill.effects.map((effect, i) =>
          i === 0 && effect.type === 'strike'
            ? { ...effect, coeff: coefficient }
            : effect,
        );
  const power =
    coefficient ??
    (first?.type === 'strike'
      ? Number('coeff' in first ? (first.coeff ?? 1) : 1)
      : 0);
  const description = skill.description
    ?.replaceAll('{level}', String(level))
    .replaceAll('{count}', String(count))
    .replaceAll('{power}', String(Math.round(power * 1000) / 10));
  const targeting =
    typeof skill.costMp === 'string'
      ? {
          ...skill.targeting,
          count: `min(${count}, floor(source.mp / ${mpRate(skill)}))`,
        }
      : skill.targeting;
  return { ...skill, effects, targeting, description };
}

export function assistantProjector(
  model: ReturnType<typeof compileAssistantModel>,
) {
  return (actorLevel: number, id: string, slot = 1) => {
    const entry = model.characters.find((c) => c.id === id);
    if (!entry || entry.status === 'disabled')
      throw new Error(`助战不可用：${id}`);
    if (!Number.isInteger(slot) || slot < 1 || slot > 3)
      throw new Error('助战席位无效');
    const { level, attrs } = assistantPanel(actorLevel, entry.profile);
    const active = entry.activeSkillIds.filter(
      (key) => (model.growth[key]?.unlockLevel ?? 0) <= level,
    );
    const ids = [...active, ...entry.passiveSkillIds];
    let behavior =
      active.length < entry.activeSkillIds.length
        ? (entry.earlyBehavior ?? entry.behavior)
        : entry.behavior;
    const skills = model.skills
      .filter((s) => ids.includes(s.id))
      .map((s) => projectSkill(s, model.growth[s.id], level));
    const rules: AutoRuleV2[] = [];
    for (const rule of entry.rules) {
      if (rule.action.type !== 'skill') {
        rules.push(rule);
        continue;
      }
      const key = rule.action.skillId;
      if (!active.includes(key)) continue;
      const minimum = model.growth[key]?.minEnemies;
      if (!minimum) {
        rules.push(rule);
        continue;
      }
      const skill = model.skills.find((s) => s.id === key)!;
      const required = Math.min(minimum, capacity(skill, level));
      behavior = behavior.replaceAll('{min}', String(required));
      const groups = 'any' in rule.when ? rule.when.any : [{ all: [] }];
      rules.push({
        ...rule,
        when: {
          any: groups.map((group) => ({
            all: [
              ...group.all,
              {
                type: 'units',
                scope: { relation: 'enemy', kind: 'any', life: 'standing' },
                where: [],
                eligible: { type: 'skill', skillId: key },
                quantifier: { count: { op: 'gte', value: required } },
              },
              {
                type: 'units',
                scope: { relation: 'self', kind: 'player', life: 'standing' },
                where: [
                  {
                    type: 'mp',
                    test: { op: 'gte', value: required * mpRate(skill) },
                  },
                ],
                quantifier: 'exists',
              },
            ],
          })),
        },
      });
    }
    const previews = entry.activeSkillIds
      .filter((key) => !active.includes(key))
      .map((key) => {
        const unlock = model.growth[key].unlockLevel!;
        const skill = projectSkill(
          model.skills.find((s) => s.id === key)!,
          model.growth[key],
          unlock,
        );
        return {
          ...skill,
          description: `${getLevelRealmStage(unlock).realm}期可用。${skill.description}`,
        };
      });
    const unit = characterBattleSkills(
      {
        id,
        name: entry.name,
        level,
        attrs,
        slot,
        side: 0,
        kind: 'player',
        skills: active,
        passives: [...entry.passiveSkillIds],
        skillLevels: Object.fromEntries(ids.map((key) => [key, level])),
      },
      skills,
      new Map(),
    );
    const strategy = freezeAutoV2(id, {
      name: entry.name,
      character: policy(rules),
      beasts: {
        common: {
          mode: 'defend',
          rules: [],
          permissions: {},
          fallback: { type: 'defend' },
        },
        byInstance: {},
      },
    });
    return {
      behavior,
      previews,
      personId: entry.personId,
      unit,
      strategy,
      statusDefs: assistantStatusDefs(skills, model.statuses),
    };
  };
}

/** 在内容加载时校验一次，不在逐场投影时重复扫描。 */
export function compileAssistantModel(roster: unknown, library: unknown) {
  return validateAssistantModel(loadAssistantModel(roster, library));
}

export function validateAssistantModel(
  model: ReturnType<typeof loadAssistantModel>,
) {
  for (const c of model.characters) {
    const active = model.skills.filter((s) => c.activeSkillIds.includes(s.id));
    const catalog = autoCatalogV2('character', active, [], model.statuses);
    const used = new Set<string>();
    for (const { action, enabled } of c.rules) {
      if (action.type === 'attack' || action.type === 'defend') continue;
      if (action.type !== 'skill' || !c.activeSkillIds.includes(action.skillId))
        throw new Error(`${c.id} 不可用的自动行动`);
      if (enabled) used.add(action.skillId);
    }
    const issues = validateAutoPolicyV2(policy(c.rules), catalog);
    if (issues.length)
      throw new Error(`${c.id} ${issues[0].path} ${issues[0].message}`);
    for (const skill of active) {
      if (!used.has(skill.id))
        throw new Error(`${c.id} 缺少启用规则 ${skill.id}`);
      for (const [level, row] of Object.entries(ASSISTANT_GROWTH[c.profile])) {
        if (Number(level) < (model.growth[skill.id]?.unlockLevel ?? 0))
          continue;
        const hp =
          typeof skill.costHp === 'string'
            ? Math.floor(row.maxHp * 0.12)
            : (skill.costHp ?? 0);
        const mp =
          mpRate(skill) *
          (typeof skill.costMp === 'string'
            ? capacity(skill, Number(level))
            : 1);
        if (mp > row.maxMp || hp >= row.maxHp)
          throw new Error(`${c.id} 在 ${level} 级无法支付 ${skill.id}`);
      }
    }
  }
  return model;
}
