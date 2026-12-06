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
} as const;
