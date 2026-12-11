import type { EnemyAction } from '@daoyou/game-domain/combat/enemies';
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { HuntBossId } from '@daoyou/game-domain/hunts';

export const mark = 'hunt.demon.mark';

const ward = 'hunt.beast.ward';
const coiled = 'hunt.python.coiled';

export const HUNT_SKILLS: SkillDef[] = [
  {
    id: coiled,
    name: '蟠身蓄势',
    tags: ['support'],
    targeting: { side: 'self' },
    effects: [
      { type: 'applyStatus', statusId: coiled, duration: 2, self: true },
    ],
  },
  {
    id: 'hunt.tail',
    name: '横江摆尾',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 2 },
    effects: [
      {
        type: 'strike', kind: 'physical',
        coeff: 1.15,
        when: { requireStatusIds: [coiled] },
      },
      {
        type: 'removeStatus',
        statusIds: [coiled],
        targeting: { side: 'self' },
      },
    ],
  },
  {
    id: 'hunt.minion.strike',
    name: '凶爪',
    tags: ['physical'],
    targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'physical', coeff: 0.6, defenseIgnore: 0.2 }],
  },
  {
    id: 'hunt.minion.bolt',
    name: '妖火',
    tags: ['spell'],
    targeting: { side: 'enemy' },
    effects: [
      { type: 'strike', kind: 'spell', power: 'level * 1.5', resultFactors: [0.65] },
    ],
  },
  {
    id: 'hunt.bolt',
    name: '妖焰',
    tags: ['spell'],
    targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'spell', coeff: 1, power: 'level * 1.5' }],
  },
  {
    id: 'hunt.heal',
    name: '噬灵回元',
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [{ type: 'heal', power: 'target.maxHp * 0.12', fixedBase: true }],
  },
  {
    id: 'hunt.mark',
    name: '魔眼凝视',
    tags: ['support'],
    targeting: { side: 'enemy' },
    effects: [{ type: 'applyStatus', statusId: mark, duration: 2 }],
  },
  {
    id: 'hunt.slam',
    name: '摧山重击',
    tags: ['physical'],
    targeting: { side: 'enemy' },
    effects: [
      { type: 'strike', kind: 'physical', coeff: 2.2 },
      { type: 'removeStatus', statusIds: [mark] },
    ],
  },
  {
    id: 'hunt.ward',
    name: '双生护体',
    tags: ['support'],
    targeting: { side: 'ally' },
    effects: [{ type: 'applyStatus', statusId: ward, duration: 2 }],
  },
  {
    id: 'hunt.strike',
    name: '破甲凶袭',
    tags: ['physical'],
    targeting: { side: 'enemy' },
    effects: [{ type: 'strike', kind: 'physical', coeff: 0.9, defenseIgnore: 0.2 }],
  },
];

export const HUNT_STATUSES: StatusDef[] = [
  {
    id: coiled,
    name: '盘身',
    description:
      '下一回合施展横江摆尾，扫击两名敌人。可驱散盘身，或提前防御。',
    kind: coiled,
    category: 'buff',
    dispellable: true,
  },
  {
    id: mark,
    name: '魔眼标记',
    description: '被魔眼锁定，下一回合将成为摧山重击的目标。不可驱散。',
    kind: mark,
    category: 'debuff',
    dispellable: false,
  },
  {
    id: ward,
    name: '双生护体',
    description: '受到的物理与法术伤害降低 55%。',
    kind: ward,
    category: 'buff',
    damageTakenPhysical: 0.45,
    damageTakenSpell: 0.45,
  },
];

const playersFirst: EnemyAction['target'] = {
  side: 'enemy',
  order: 'rotate',
  preferKind: 'player',
  onlyPreferredWhenPresent: true,
};
const rotating: EnemyAction['target'] = { side: 'enemy', order: 'rotate' };

function offense(skill: string, target: EnemyAction['target']): EnemyAction[] {
  return [
    { priority: 1, skill, target },
    { priority: 0, target },
  ];
}

function tigerWard(offset: number): EnemyAction[] {
  return [
    {
      priority: 1,
      skill: 'hunt.ward',
      round: { every: 3, offset },
      target: { side: 'ally', binding: 'mate' },
    },
    { priority: 0, target: playersFirst },
  ];
}

export const HUNT_ACTIONS = {
  strike: offense('hunt.strike', playersFirst),
  bolt: offense('hunt.bolt', playersFirst),
  minionStrike: offense('hunt.minion.strike', rotating),
  minionBolt: offense('hunt.minion.bolt', rotating),
  markAndSlam: [
    {
      priority: 2,
      skill: 'hunt.slam',
      target: { side: 'enemy', anyStatus: [mark] },
    },
    {
      priority: 1,
      skill: 'hunt.mark',
      round: { every: 2, offset: 1 },
      target: playersFirst,
    },
    { priority: 0, target: playersFirst },
  ],
  protectBoss: [
    {
      priority: 1,
      skill: 'hunt.heal',
      round: { every: 3, offset: 1 },
      maxUses: 3,
      target: { side: 'ally', binding: 'boss', hpAtMost: 0.75 },
    },
    { priority: 0, target: playersFirst },
  ],
  python: [
    {
      priority: 3,
      skill: 'hunt.tail',
      selfHas: coiled,
      target: { ...playersFirst, count: 2 },
    },
    {
      priority: 2,
      skill: coiled,
      round: { every: 4, offset: 1 },
      target: { side: 'self' },
    },
    ...offense('hunt.strike', playersFirst),
  ],
  tigerBoss: tigerWard(0),
  tigerElite: tigerWard(1),
} satisfies Record<string, EnemyAction[]>;

// Each formation reserves one boss and one elite; the remaining six are fodder.
export const formations: Record<
  HuntBossId,
  {
    bossActions?: keyof typeof HUNT_ACTIONS;
    eliteActions?: keyof typeof HUNT_ACTIONS;
    bossScale?: Partial<
      Record<'maxHp' | 'physicalDef' | 'magicDef' | 'speed', number>
    >;
    dodgeAboveHitPerLevel?: number;
    elite: string;
    minions: [string, string];
    icons?: { elite: string; minions: [string, string] };
  }
> = {
  heretic: {
    eliteActions: 'protectBoss',
    elite: '噬灵护法',
    minions: ['邪修刀客', '邪修术士'],
    icons: {
      elite: 'icon:portrait-wanderer-m',
      minions: ['icon:portrait-disciple-m', 'icon:portrait-disciple-f'],
    },
  },
  demon: {
    bossActions: 'markAndSlam',
    elite: '魔眼侍卫',
    minions: ['古魔爪牙', '魔焰侍从'],
    icons: {
      elite: 'icon:portrait-manifest-demonic',
      minions: ['icon:portrait-yaoguai', 'icon:portrait-manifest-demonic'],
    },
  },
  beast: {
    bossActions: 'tigerBoss',
    eliteActions: 'tigerElite',
    elite: '伴生冥虎',
    minions: ['冥虎幼兽', '幽火虎妖'],
  },
  bloodPython: {
    bossScale: { maxHp: 2.6 },
    bossActions: 'python',
    elite: '血鳞蟒卫',
    minions: ['血鳞幼蟒', '赤焰蛇妖'],
  },
  ironTurtle: {
    bossScale: { physicalDef: 6, magicDef: 0.6 },
    elite: '负山鼋卫',
    minions: ['铁甲幼鼋', '寒水鼋妖'],
  },
  mistToad: {
    bossScale: { magicDef: 6, physicalDef: 0.6 },
    bossActions: 'bolt',
    eliteActions: 'bolt',
    elite: '吐霞蟾将',
    minions: ['青皮蟾妖', '霞雾蟾妖'],
  },
  gildedCorpse: {
    bossScale: { maxHp: 0.45, physicalDef: 6, magicDef: 6 },
    elite: '守陵尸将',
    minions: ['披甲行尸', '幽火尸卒'],
  },
  shadowMarten: {
    bossScale: { speed: 1.3 },
    dodgeAboveHitPerLevel: 6,
    elite: '逐风貂卫',
    minions: ['掠影幼貂', '月火貂妖'],
  },
};

export const HUNT_ENEMY_COUNT = 8;
