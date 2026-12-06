import type { EnemyPack } from '@daoyou/game-domain/combat/enemies';
import { EXORCISM_SKILLS } from '../../dungeon/exorcism/skills.js';
import { HUNT_SKILLS, HUNT_STATUSES } from '../../hunts/combat.js';
import { STANDARD_ENEMY_SKILLS, STANDARD_ENEMY_STATUSES } from './abilities.js';

const foes = { side: 'enemy', order: 'rotate' } as const;
const playersFirst = { ...foes, preferKind: 'player' } as const;
const playerLine = { ...playersFirst, onlyPreferredWhenPresent: true } as const;
const protectedAlly = { side: 'ally', binding: 'protected' } as const;
const self = { side: 'self' } as const;
const cycle = (every: number, offset: number) => ({ every, offset });

function single(
  id: string,
  skill: string,
  statuses?: string[],
): EnemyPack['kits'][number] {
  return {
    id,
    actions: [{ priority: 40, skill, target: playersFirst }],
    statuses,
  };
}

function charge(id: string, skill: string): EnemyPack['kits'][number] {
  const ready = `${skill}.ready`;
  const spent = `${skill}.spent`;
  return {
    id,
    statuses: [ready, spent],
    actions: [
      { priority: 100, skill, selfHas: ready, target: { ...foes, count: 8 } },
      {
        priority: 90,
        skill: ready,
        selfHpAtMost: 0.4,
        selfLacks: spent,
        target: self,
      },
    ],
  };
}

function support(
  id: string,
  skill: string,
  offset: number,
): EnemyPack['kits'][number] {
  return {
    id,
    statuses: [skill],
    actions: [
      {
        id: 'reinforce',
        priority: 75,
        skill,
        optIn: true,
        target: { ...protectedAlly, withoutStatus: skill },
      },
      {
        id: 'cycle',
        priority: 70,
        skill,
        target: protectedAlly,
        round: cycle(3, offset),
      },
    ],
  };
}

export const CHARGED_SPELL_KIT = charge('charged-spell', 'enemy.charged-spell');

export const STANDARD_ENEMY_KITS: EnemyPack['kits'] = [
  {
    id: 'cleave',
    actions: [
      {
        priority: 30,
        skill: 'enemy.cleave',
        target: { ...playerLine, min: 2, count: 2 },
        round: { ...cycle(2, 0), includeSlot: true },
      },
    ],
  },
  {
    id: 'volley',
    actions: [
      {
        priority: 30,
        skill: 'enemy.volley',
        target: { ...playerLine, min: 2, count: 3 },
        round: { ...cycle(2, 0), includeSlot: true },
      },
      { priority: 20, skill: 'hunt.bolt', target: playersFirst },
    ],
  },
  {
    id: 'seal',
    statuses: ['enemy.seal'],
    actions: [
      {
        priority: 60,
        skill: 'enemy.triple-seal',
        target: {
          ...playersFirst,
          withoutStatus: 'enemy.seal',
          min: 2,
          count: 3,
        },
      },
      {
        priority: 59,
        skill: 'enemy.seal',
        target: { ...playersFirst, withoutStatus: 'enemy.seal' },
        round: cycle(3, 2),
      },
    ],
  },
  {
    id: 'restoration',
    actions: [
      {
        priority: 80,
        skill: 'enemy.restoration',
        target: { side: 'ally', order: 'lowest-hp', hpAtMost: 0.8 },
        round: cycle(3, 2),
        maxUses: 1,
      },
    ],
  },
  support('bodyguard', 'enemy.damage-share', 1),
  support('damage-boost', 'enemy.damage-boost', 2),
  single('armor-break', 'enemy.armor-break', ['enemy.armor-break']),
  single('slow-strike', 'enemy.slow-strike', ['enemy.slow-strike']),
  single('mana-drain', 'exorcism.demonic.drain'),
  {
    id: 'pursue-armor-break',
    actions: [
      {
        id: 'pursuit',
        priority: 10,
        target: { ...playerLine, anyStatus: ['enemy.armor-break'] },
      },
    ],
  },
  {
    id: 'claw',
    actions: [{ priority: 20, skill: 'hunt.minion.strike', target: foes }],
  },
  {
    id: 'fire-bolt',
    actions: [{ priority: 20, skill: 'hunt.minion.bolt', target: foes }],
  },
  {
    id: 'mark-and-strike',
    statuses: ['hunt.demon.mark'],
    actions: [
      {
        priority: 88,
        skill: 'hunt.slam',
        target: { ...foes, anyStatus: ['hunt.demon.mark'] },
      },
      {
        priority: 87,
        skill: 'hunt.mark',
        target: playersFirst,
        round: cycle(3, 1),
      },
    ],
  },
  CHARGED_SPELL_KIT,
  charge('charged-sweep', 'enemy.charged-sweep'),
  { id: 'focus-players', actions: [{ priority: 1, target: playersFirst }] },
];

const sharedIds = new Set(
  STANDARD_ENEMY_KITS.flatMap(({ actions }) =>
    (actions ?? []).flatMap(({ skill }) => (skill ? [skill] : [])),
  ),
);

export const STANDARD_ENEMY_DEFINITIONS = {
  skills: [
    ...STANDARD_ENEMY_SKILLS,
    ...[...HUNT_SKILLS, ...EXORCISM_SKILLS].filter(({ id }) =>
      sharedIds.has(id),
    ),
  ],
  statuses: [
    ...STANDARD_ENEMY_STATUSES,
    ...HUNT_STATUSES.filter(({ id }) => id === 'hunt.demon.mark'),
  ],
};
