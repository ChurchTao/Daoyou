import type { SkillDef } from '@daoyou/combat-core/types';
import type { EnemyPack } from '@daoyou/game-domain/combat/enemies';
import { STANDARD_ENEMY_KITS } from './kits.js';

const foe = { side: 'enemy', order: 'rotate', preferKind: 'player' } as const;
const vulnerableFoe = { ...foe, order: 'lowest-hp' } as const;
const ally = { side: 'ally', order: 'lowest-hp', hpAtMost: 0.8 } as const;
const cycle = (every: number, offset: number) => ({ every, offset });

const bursts = ['mark-and-strike', 'charged-spell', 'charged-sweep'].map(
  (id) => {
    const kit = STANDARD_ENEMY_KITS.find((entry) => entry.id === id)!;
    return {
      ...kit,
      id: `independent-${id}`,
      actions: kit.actions?.map((action) => ({ ...action, tags: ['burst'] })),
    };
  },
);

export const RANDOM_ENEMY_KITS: EnemyPack['kits'] = [
  ...bursts,
  {
    id: 'single-seal',
    actions: [
      {
        skill: 'enemy.seal',
        priority: 59,
        tags: ['control'],
        fromRound: 2,
        round: cycle(3, 2),
        target: { ...foe, withoutStatus: 'enemy.seal' },
      },
    ],
  },
  {
    id: 'wide-seal',
    actions: [
      {
        skill: 'enemy.triple-seal',
        priority: 60,
        tags: ['control', 'wide-control'],
        fromRound: 3,
        round: cycle(4, 3),
        target: { ...foe, withoutStatus: 'enemy.seal', min: 2, count: 3 },
      },
    ],
  },
  {
    id: 'limited-heal',
    actions: [
      {
        skill: 'enemy.restoration',
        priority: 80,
        tags: ['healing'],
        maxUses: 1,
        round: cycle(3, 2),
        target: ally,
      },
    ],
  },
  {
    id: 'repeated-heal',
    actions: [
      {
        skill: 'enemy.restoration',
        priority: 85,
        tags: ['healing', 'repeated-heal'],
        maxUses: 2,
        round: cycle(3, 2),
        target: ally,
      },
    ],
  },
  {
    id: 'protect-wounded-ally',
    actions: [
      {
        skill: 'enemy.damage-share',
        priority: 70,
        round: cycle(3, 1),
        target: {
          ...ally,
          excludeSelf: true,
          withoutStatus: 'enemy.damage-share',
        },
      },
    ],
  },
  {
    id: 'empower-attacking-ally',
    actions: [
      {
        skill: 'enemy.damage-boost',
        priority: 68,
        tags: ['amplify'],
        fromRound: 2,
        round: cycle(3, 2),
        target: {
          side: 'ally',
          order: 'highest-attack',
          excludeSelf: true,
          withoutStatus: 'enemy.damage-boost',
        },
      },
    ],
  },
  {
    id: 'pressure-wounded-enemy',
    actions: [
      {
        skill: 'enemy.armor-break',
        priority: 40,
        fromRound: 2,
        round: cycle(3, 2),
        target: { ...vulnerableFoe, hpAtMost: 0.75 },
      },
    ],
  },
  {
    id: 'draining-strike',
    actions: [
      {
        skill: 'exorcism.demonic.drain',
        priority: 40,
        fromRound: 2,
        round: cycle(3, 2),
        target: foe,
      },
    ],
  },
];

export const PANEL_HEALING_SKILL: SkillDef = {
  id: 'enemy.panel-restoration',
  name: '回元',
  tags: ['support'],
  targeting: { side: 'ally' },
  effects: [{ type: 'heal', power: 'target.maxHp * 0.065' }],
};

export const PANEL_HEALING_KITS: EnemyPack['kits'] = RANDOM_ENEMY_KITS.flatMap(
  ({ id, actions }) =>
    id === 'limited-heal' || id === 'repeated-heal'
      ? [
          {
            id: `panel-${id}`,
            actions: actions?.map((action) => ({
              ...action,
              skill: PANEL_HEALING_SKILL.id,
            })),
          },
        ]
      : [],
);
