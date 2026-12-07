import type {
  SkillDef,
  SkillEffect,
  StatusDef,
} from '@daoyou/combat-core/types';

type Definitions = { skills: SkillDef[]; statuses: StatusDef[] };

function attack(
  id: string,
  name: string,
  type: 'physicalHit' | 'spellHit',
  count: number,
  coeff: number,
): SkillDef {
  return {
    id,
    name,
    tags: [type === 'physicalHit' ? 'physical' : 'spell'],
    targeting: { side: 'enemy', count },
    effects: [{ type, coeff }],
  };
}

function buff(
  id: string,
  name: string,
  effects: Partial<StatusDef>,
): Definitions {
  return {
    skills: [
      {
        id,
        name,
        tags: ['support'],
        targeting: { side: 'ally' },
        effects: [{ type: 'applyStatus', statusId: id, duration: 2 }],
      },
    ],
    statuses: [{ id, kind: id, name, category: 'buff', ...effects }],
  };
}

function chargedAttack(
  id: string,
  name: string,
  warningName: string,
  hit: SkillEffect,
): Definitions {
  const warning = `${id}.ready`;
  const spent = `${id}.spent`;
  return {
    skills: [
      {
        id: warning,
        name: warningName,
        tags: ['support'],
        targeting: { side: 'self' },
        effects: [
          { type: 'applyStatus', statusId: warning, duration: 2, self: true },
        ],
      },
      {
        id,
        name,
        tags: [hit.type === 'physicalHit' ? 'physical' : 'spell'],
        targeting: { side: 'enemy', mode: 'all', count: 8 },
        effects: [
          hit,
          {
            type: 'removeStatus',
            statusIds: [warning],
            targeting: { side: 'self' },
          },
          { type: 'applyStatus', statusId: spent, duration: 999, self: true },
        ],
      },
    ],
    statuses: [
      {
        id: warning,
        kind: warning,
        name: warningName,
        category: 'buff',
        description: `下一回合施展${name}，攻击所有敌人。不可驱散。`,
        dispellable: false,
      },
      {
        id: spent,
        kind: spent,
        name: `${name}已发`,
        description: `${name}已施放，本场战斗不再蓄势施放。`,
        category: 'buff',
        dispellable: false,
      },
    ],
  };
}

const sealId = 'enemy.seal';
const sealStatus: StatusDef = {
  id: sealId,
  kind: sealId,
  name: '禁术',
  description: '无法施展神通，行动时强制普通攻击。',
  category: 'control',
  isSeal: true,
  commandPolicy: 'storedAttack',
  sealScope: 'skills',
};
const seal = (
  id: string,
  name: string,
  count: number,
  cooldownRounds?: number,
): SkillDef => ({
  id,
  name,
  tags: ['spell', 'seal'],
  cooldownRounds,
  targeting: { side: 'enemy', count },
  sealBase: 95,
  effects: [
    { type: 'applyStatus', statusId: sealId, duration: 1, hit: 'seal' },
  ],
});

const armorId = 'enemy.armor-break';
const slowId = 'enemy.slow-strike';
const bundles = [
  buff('enemy.damage-share', '借甲', {
    description: '受到伤害时，自身承受 75%；施术护法在场时，另承受 25%。',
    sourceBound: true,
    redirectTaken: { keep: 0.75, toCaster: 0.25 },
  }),
  buff('enemy.damage-boost', '助焰', {
    description: '造成的物理与法术伤害提高 20%。',
    damageDealtPhysical: 1.2,
    damageDealtSpell: 1.2,
  }),
  chargedAttack('enemy.charged-spell', '裂阵冲击', '裂阵蓄势', {
    type: 'spellHit',
    coeff: 1.4,
    power: 'level * 1.4',
  }),
  chargedAttack('enemy.charged-sweep', '震阵横扫', '震阵蓄势', {
    type: 'physicalHit',
    coeff: 0.9,
  }),
];

export const STANDARD_ENEMY_SKILLS: SkillDef[] = [
  attack('enemy.cleave', '横扫', 'physicalHit', 2, 0.65),
  attack('enemy.volley', '群焰', 'spellHit', 3, 0.63),
  seal(sealId, '禁术咒', 1),
  seal('enemy.triple-seal', '三才缄灵咒', 3, 3),
  {
    id: 'enemy.restoration',
    name: '回元',
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 'target.maxHp * 0.09', fixedBase: true }],
  },
  {
    id: armorId,
    name: '裂甲',
    tags: ['physical'],
    targeting: { side: 'enemy' },
    effects: [
      { type: 'physicalHit', coeff: 0.8, defenseIgnore: 0.25 },
      { type: 'applyStatus', statusId: armorId, duration: 2 },
    ],
  },
  {
    id: slowId,
    name: '缚足',
    tags: ['spell'],
    targeting: { side: 'enemy' },
    effects: [
      { type: 'spellHit', coeff: 0.7 },
      { type: 'applyStatus', statusId: slowId, duration: 2 },
    ],
  },
  ...bundles.flatMap(({ skills }) => skills),
];
export const STANDARD_ENEMY_STATUSES: StatusDef[] = [
  sealStatus,
  {
    id: armorId,
    kind: armorId,
    name: '裂甲',
    category: 'debuff',
    description: '受到的物理伤害提高 13%。',
    damageTakenPhysical: 1.13,
  },
  {
    id: slowId,
    kind: slowId,
    name: '缚足',
    category: 'debuff',
    description: '速度降低基础速度的 15%，向下取整。',
    speedMod: '-floor(target.speed * 0.15)',
  },
  ...bundles.flatMap(({ statuses }) => statuses),
];

export function roundEscalation(
  id: string,
  name: string,
  warningName: string,
  warningRound: number,
  increment: number,
): Definitions {
  const warningId = `${id}.warning`;
  return {
    skills: [
      {
        id,
        name,
        tags: ['passive'],
        targeting: { side: 'self' },
        effects: [],
        modifiers: [
          {
            damageResultFactor: `1 + max(0, round - ${warningRound}) * ${increment}`,
          },
        ],
        hooks: [
          {
            on: 'onRoundStart',
            aim: 'self',
            when: { expression: `round == ${warningRound}` },
            effects: [
              {
                type: 'applyStatus',
                statusId: warningId,
                duration: 2,
                self: true,
              },
            ],
          },
        ],
      },
    ],
    statuses: [
      {
        id: warningId,
        kind: warningId,
        name: warningName,
        category: 'buff',
        description: `第 ${warningRound + 1} 回合起，造成的物理与法术伤害每回合增加 ${Math.round(increment * 100)}%（按原伤害累加）。不可驱散。`,
        dispellable: false,
      },
    ],
  };
}
