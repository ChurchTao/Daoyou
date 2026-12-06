export const SECT_NPC_TEMPLATES = {
  mine_patrol: {
    name: '岩牙矿兽',
    kind: 'normal',
    icon: 'icon:beast-rock-boar',
    skills: [],
    isCharacter: 0,
  },
  elder_trial: {
    name: '长老试炼化身',
    kind: 'boss',
    icon: 'icon:portrait-elder-m',
    skills: ['beast.spirit-flame'],
    isCharacter: 1,
  },
} as const;
