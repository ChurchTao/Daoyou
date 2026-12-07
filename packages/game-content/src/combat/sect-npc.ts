export const SECT_NPC_TEMPLATES = {
  mine_patrol: {
    name: '岩牙矿兽',
    icon: 'icon:beast-rock-boar',
    isCharacter: 0,
    budget: { rounds: 2.8, output: 0.72 },
    kits: ['windup'],
    tactics: {},
  },
  elder_trial: {
    name: '长老试炼化身',
    icon: 'icon:portrait-elder-m',
    isCharacter: 1,
    budget: { rounds: 6.5, output: 1.12 },
    kits: ['measured-bolt', 'windup'],
    tactics: { windup: { 'duel.poised': { round: { every: 4, offset: 3 } } } },
  },
  weekly_tournament: {
    name: '演武弟子',
    icon: 'icon:cultivator-male-avatar',
    isCharacter: 1,
    budget: { rounds: 4.5, output: 0.9 },
    kits: ['measured-bolt', 'set-shield'],
    tactics: {},
  },
  weekly_bounty_battle: {
    name: '悬赏修士',
    icon: 'icon:cultivator-male-avatar',
    isCharacter: 1,
    budget: { rounds: 5.5, output: 1.05 },
    kits: ['measured-bolt', 'windup'],
    tactics: { windup: { 'duel.poised': { round: { every: 4, offset: 2 } } } },
  },
} as const;

export const SECT_TASK_ENEMY_DIFFICULTY_SCALE = {
  easy: 0.8,
  normal: 0.9,
  hard: 1,
  elite: 1.15,
} as const;
