import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';

export const INVASION_MONSTERS = {
  physical: {
    name: '裂锋魔卒',
    hp: 1,
    attack: 1.2,
    speed: 1,
    skills: ['invasion.v2.cleave'],
  },
  spell: {
    name: '焚魂魔卒',
    hp: 1.2,
    attack: 1,
    speed: 0.95,
    skills: ['hunt.bolt', 'invasion.v2.volley'],
  },
  seal: {
    name: '封咒魔卒',
    hp: 0.9,
    attack: 0.65,
    speed: 1.2,
    skills: ['invasion.v2.seal', 'invasion.v2.triple-seal'],
  },
  heal: {
    name: '回元魔侍',
    hp: 1,
    attack: 0.65,
    speed: 0.95,
    skills: ['invasion.v2.heal'],
  },
  boost: {
    name: '助焰魔侍',
    hp: 1,
    attack: 0.65,
    speed: 1.2,
    skills: ['invasion.v2.boost'],
  },
  borrow: {
    name: '借甲魔卫',
    hp: 1,
    attack: 0.8,
    speed: 1,
    skills: ['invasion.borrow'],
  },
  armor: {
    name: '裂甲魔卒',
    hp: 1,
    attack: 0.85,
    speed: 1.2,
    skills: ['invasion.armor'],
  },
  slow: {
    name: '缚足魔卒',
    hp: 1,
    attack: 0.85,
    speed: 1.2,
    skills: ['invasion.slow'],
  },
  drain: {
    name: '噬法魔卒',
    hp: 1,
    attack: 0.85,
    speed: 1,
    skills: ['exorcism.demonic.drain'],
  },
  physicalWard: {
    name: '卸锋魔卫',
    hp: 1,
    attack: 0.9,
    speed: 0.95,
    skills: [],
    ward: 'physical',
  },
  spellWard: {
    name: '避法魔卫',
    hp: 1,
    attack: 0.9,
    speed: 0.95,
    skills: [],
    ward: 'spell',
  },
  dualWard: {
    name: '两仪魔卫',
    hp: 0.75,
    attack: 0.85,
    speed: 0.95,
    skills: [],
    ward: 'dual',
  },
  thick: { name: '血囊魔卒', hp: 1.6, attack: 0.8, speed: 0.9, skills: [] },
  brute: { name: '蛮力魔卒', hp: 0.95, attack: 1.4, speed: 0.95, skills: [] },
  minionPhysical: {
    name: '凶爪喽啰',
    hp: 1,
    attack: 0.55,
    speed: 0.9,
    skills: ['hunt.minion.strike'],
  },
  minionSpell: {
    name: '妖火喽啰',
    hp: 1,
    attack: 0.55,
    speed: 0.9,
    skills: ['hunt.minion.bolt'],
  },
} as const;

type Monster = keyof typeof INVASION_MONSTERS;
type Formation = {
  main: 'physical' | 'spell' | 'seal';
  feature: Monster | 'mark' | 'rift' | 'sweep';
  guards: readonly [Monster, Monster];
  elites: readonly [Monster, Monster];
};

export const INVASION_WAVE_FORMATIONS = [
  [
    {
      main: 'physical',
      feature: 'armor',
      guards: ['heal', 'spellWard'],
      elites: ['slow', 'spell'],
    },
    {
      main: 'physical',
      feature: 'slow',
      guards: ['borrow', 'physicalWard'],
      elites: ['armor', 'brute'],
    },
    {
      main: 'physical',
      feature: 'mark',
      guards: ['heal', 'borrow'],
      elites: ['armor', 'dualWard'],
    },
  ],
  [
    {
      main: 'spell',
      feature: 'slow',
      guards: ['boost', 'physicalWard'],
      elites: ['drain', 'physical'],
    },
    {
      main: 'seal',
      feature: 'drain',
      guards: ['borrow', 'spellWard'],
      elites: ['spell', 'slow'],
    },
    {
      main: 'spell',
      feature: 'rift',
      guards: ['borrow', 'boost'],
      elites: ['drain', 'thick'],
    },
  ],
  [
    {
      main: 'physical',
      feature: 'spellWard',
      guards: ['heal', 'physicalWard'],
      elites: ['spell', 'thick'],
    },
    {
      main: 'seal',
      feature: 'dualWard',
      guards: ['heal', 'physicalWard'],
      elites: ['brute', 'spell'],
    },
    {
      main: 'physical',
      feature: 'sweep',
      guards: ['heal', 'spellWard'],
      elites: ['seal', 'spell'],
    },
  ],
] as const satisfies readonly (readonly [Formation, Formation, Formation])[];

const wards = [
  { kind: 'physical', physical: 0.7 },
  { kind: 'spell', spell: 0.7 },
  { kind: 'dual', physical: 0.8, spell: 0.8 },
];

export const INVASION_WAVE_SKILLS: SkillDef[] = [
  {
    id: 'invasion.v2.cleave',
    name: '横扫',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 2 },
    effects: [{ type: 'physicalHit', coeff: 0.65 }],
  },
  {
    id: 'invasion.v2.volley',
    name: '群焰',
    tags: ['spell'],
    targeting: { side: 'enemy', count: 3 },
    effects: [{ type: 'spellHit', coeff: 0.63 }],
  },
  ...[
    { id: 'invasion.v2.seal', name: '禁术咒', count: 1 },
    {
      id: 'invasion.v2.triple-seal',
      name: '三才缄灵咒',
      count: 3,
      cooldownRounds: 3,
    },
  ].map(({ id, name, count, cooldownRounds }): SkillDef => ({
    id,
    name,
    cooldownRounds,
    tags: ['spell', 'seal'],
    targeting: { side: 'enemy', count },
    sealBase: 95,
    effects: [
      {
        type: 'applyStatus',
        statusId: 'invasion.v2.seal',
        duration: 1,
        hit: 'seal',
      },
    ],
  })),
  {
    id: 'invasion.v2.heal',
    name: '回元',
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 'target.maxHp * 0.09', fixedBase: true }],
  },
  {
    id: 'invasion.v2.boost',
    name: '助焰',
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [
      { type: 'applyStatus', statusId: 'invasion.v2.boost', duration: 2 },
    ],
  },
  {
    id: 'invasion.v2.sweep-warning',
    name: '震阵蓄势·下回合横扫',
    tags: ['support'],
    targeting: { side: 'self' },
    effects: [
      {
        type: 'applyStatus',
        statusId: 'invasion.v2.sweep-warning',
        duration: 2,
        self: true,
      },
    ],
  },
  {
    id: 'invasion.v2.sweep',
    name: '震阵横扫',
    tags: ['physical'],
    targeting: { side: 'enemy', mode: 'all', count: 8 },
    effects: [
      { type: 'physicalHit', coeff: 0.9 },
      {
        type: 'removeStatus',
        statusIds: ['invasion.v2.sweep-warning'],
        targeting: { side: 'self' },
      },
      {
        type: 'applyStatus',
        statusId: 'invasion.unleashed',
        duration: 999,
        self: true,
      },
    ],
  },
  {
    id: 'invasion.v2.pressure',
    name: '魔势',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    modifiers: [{ damageResultFactor: '1 + max(0, round - 24) * 0.15' }],
  },
  {
    id: 'invasion.v2.pressure-warning',
    name: '魔势将至',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    hooks: [
      {
        on: 'onRoundStart',
        aim: 'self',
        when: { expression: 'round == 24' },
        effects: [
          {
            type: 'applyStatus',
            statusId: 'invasion.v2.pressure-warning',
            duration: 2,
            self: true,
          },
        ],
      },
    ],
  },
  ...wards.map(({ kind }): SkillDef => ({
    id: `invasion.v2.ward.${kind}`,
    name: '抗性',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    hooks: [
      {
        on: 'onRoundStart',
        aim: 'self',
        when: { oncePerBattle: true },
        effects: [
          {
            type: 'applyStatus',
            statusId: `invasion.v2.ward.${kind}`,
            duration: 999,
            self: true,
          },
        ],
      },
    ],
  })),
];

export const INVASION_WAVE_STATUSES: StatusDef[] = [
  {
    id: 'invasion.v2.seal',
    kind: 'invasion.v2.seal',
    name: '禁术·只能普通攻击',
    category: 'control',
    isSeal: true,
    commandPolicy: 'storedAttack',
    blockedCommands: [
      'skill',
      'defend',
      'protect',
      'item',
      'summon',
      'recall',
      'catch',
      'flee',
    ],
  },
  {
    id: 'invasion.v2.boost',
    kind: 'invasion.v2.boost',
    name: '助焰',
    category: 'buff',
    damageDealtPhysical: 1.2,
    damageDealtSpell: 1.2,
  },
  {
    id: 'invasion.v2.sweep-warning',
    kind: 'invasion.v2.sweep-warning',
    name: '震阵蓄势·下回合横扫',
    category: 'buff',
    dispellable: false,
  },
  {
    id: 'invasion.v2.pressure-warning',
    kind: 'invasion.v2.pressure-warning',
    name: '魔势将至·第 25 回合起每回合增伤 15%',
    category: 'buff',
    dispellable: false,
  },
  ...wards.map(({ kind, physical, spell }, index): StatusDef => ({
    id: `invasion.v2.ward.${kind}`,
    kind: 'invasion.v2.ward',
    name: ['抗物理', '抗法术', '物法双抗'][index],
    category: 'buff',
    dispellable: false,
    damageTakenPhysical: physical,
    damageTakenSpell: spell,
  })),
];
