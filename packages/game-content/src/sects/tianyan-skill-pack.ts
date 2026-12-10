import type { SkillDef, SkillEffect } from '@daoyou/combat-core/types';
import type { SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import { sectSkillLearning } from './skill-learning.js';
import {
  TIANYAN_FACT,
  tianyanMarkId,
  tianyanNodePassive,
  type TianyanElement,
} from './tianyan-foundation.js';

export const TIANYAN_SKILL_ID = {
  Wood: 'tianyan.skill.wood',
  Fire: 'tianyan.skill.fire',
  Earth: 'tianyan.skill.earth',
  Metal: 'tianyan.skill.metal',
  Water: 'tianyan.skill.water',
  Clarity: 'tianyan.skill.clarity',
  Ultimate: 'tianyan.skill.five_qi',
} as const;

export const TIANYAN_ORDINARY = {
  wood: { coeff: 0.9, secondary: 0.7, power: 0.9 },
  fire: { coeff: 0.9, secondary: 0.73, power: 0.8 },
  earth: { coeff: 0.88, secondary: 0.65, power: 0.95 },
  metal: { coeff: 0.98, secondary: 0.52, power: 1.45 },
  water: { coeff: 0.86, secondary: 0.68, power: 0.65 },
} as const;
const mark = (element: TianyanElement) => 'hasStatus.' + tianyanMarkId(element);
const known = (node: string) => 'known.' + tianyanNodePassive(node);
const prior = (key: string) => `(round>=2)*(fact.${key}==round-1)`;
const generated = prior(TIANYAN_FACT.Generate);
const overcome = prior(TIANYAN_FACT.Overcome);
const noMark =
  '(1-' +
  Object.keys(TIANYAN_ORDINARY)
    .map((element) => mark(element as TianyanElement))
    .join('-') +
  ')';
const normalCount = '2+(skillLevel>=35)';
const extraFire = `max(0,targets-(${normalCount}))`;
const focusedWater = `(${mark('fire')}*${known('focus')})`;
const skillRule = (rule: string, dealsDirectDamage = true): SkillEffect => ({
  type: 'rule',
  rule: 'tianyan.' + rule,
  ...(dealsDirectDamage && { dealsDirectDamage: true }),
});

function elemental(
  element: TianyanElement,
  name: string,
  description: string,
  count: SkillDef['targeting']['count'],
  cost: string,
): SkillDef {
  const turn = `(1-0.15*${noMark}*(1-fact.${TIANYAN_FACT.Started}))`;
  return {
    id: 'tianyan.skill.' + element,
    school: 'tianyan',
    name,
    description,
    tags: ['spell'],
    formula: 'spell',
    costMp: `ceil((${cost})*${turn})`,
    targeting: {
      side: 'enemy',
      mode: 'fill',
      count,
      maxSelected: 1,
      requireSelectedPrimary: true,
    },
    sealBase: element === 'earth' ? 36 : undefined,
    modifiers:
      element === 'metal'
        ? [
            {
              barrierDrainBonus: '0.30+0.20*' + known('break_wall'),
              when: { damageOrigins: ['action-direct'] },
            },
          ]
        : undefined,
    effects: [skillRule('elemental')],
  };
}

const definitions: SkillDef[] = [
  elemental(
    'wood',
    '森罗缚',
    '攻击敌人并施加[[tianyan.status.bind]]。持水印触发滋荣，持土印触发裂土。',
    '1+(skillLevel>=90)',
    '70+25*max(0,targets-1)',
  ),
  elemental(
    'fire',
    '焚天流火',
    '群体法术。持木印触发扩大覆盖的燎原，持金印触发降低敌方攻势的熔锋。',
    `${normalCount}+${mark('wood')}*(1+(skillLevel>=60))`,
    `38*min(targets,${normalCount})+26*${extraFire}-26*(${extraFire}>0)*${known('wind')}*${generated}`,
  ),
  elemental(
    'earth',
    '山河倾覆',
    '攻击敌人，对首目标施加[[tianyan.status.weaken]]。持火印触发烬垒，持水印触发[[tianyan.status.seal]]。',
    '1+(skillLevel>=90)',
    '75+26*max(0,targets-1)',
  ),
  elemental(
    'metal',
    '天锋一线',
    '攻击一名敌人，额外损毁护盾。持土印触发淬锋，持木印触发断枝。',
    `1+${mark('earth')}*${known('split')}`,
    '90+30*max(0,targets-1)',
  ),
  elemental(
    'water',
    '沧海横流',
    '省法力的群法。持金印触发凝露，持火印触发蒸腾。',
    `(${normalCount})*(1-${focusedWater})+${focusedWater}`,
    `34*targets*(1-${focusedWater})+100*${focusedWater}`,
  ),
  {
    id: TIANYAN_SKILL_ID.Clarity,
    school: 'tianyan',
    name: '澄灵诀',
    description:
      '净化一名存活友方的持续伤害或普通减益，优先持续伤害。保留法印。',
    tags: ['spell'],
    costMp: 76,
    cooldownRounds: 2,
    failWithoutFallback: true,
    targeting: {
      side: 'ally',
      mode: 'explicit',
      maxSelected: 1,
      requireSelectedPrimary: true,
    },
    effects: [skillRule('clarity', false)],
  },
  {
    id: TIANYAN_SKILL_ID.Ultimate,
    school: 'tianyan',
    name: '五气归元',
    description:
      '上回合有效相生后，攻击至多五名敌人，命中后立即给气血比例最低的至多两名伤员回血。上回合有效相克后，只攻击首目标，忽视40%法防并额外损毁护盾。施放后休息一回合。',
    tags: ['spell'],
    formula: 'spell',
    costMp: 0,
    failWithoutFallback: true,
    resourceCosts: [{ resourceId: DAO_RAGE_RESOURCE_ID, amount: 130 }],
    requirement: generated + '+' + overcome,
    targeting: {
      side: 'enemy',
      mode: 'fill',
      count: `1+4*${generated}`,
      maxSelected: 1,
      requireSelectedPrimary: true,
    },
    modifiers: [{ barrierDrainBonus: 0.75, when: { expression: overcome } }],
    effects: [skillRule('ultimate', false)],
  },
];

export const TIANYAN_SKILLS: SectSkillDefV6[] = definitions.map(
  (definition) => ({
    ...sectSkillLearning(definition.id),
    kind: 'active',
    definition,
  }),
);
