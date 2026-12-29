import type { HuntBossId } from '@daoyou/game-domain/hunts';

export const HUNT_BOSSES = {
  heretic: {
    name: '噬灵邪修',
    icon: 'icon:portrait-heretic-master',
    hint: '邪修气血降至四分之三时，护法每三回合有一次疗伤机会，最多三次。可在施术前封住护法，或先击倒他。',
  },
  demon: {
    name: '六目古魔',
    icon: 'icon:portrait-demon-six-eye',
    hint: '魔眼盯上谁，古魔下一回合便会向谁挥出重击。被盯上的道友宜先防御，同伴可用保护或救援接应。',
  },
  beast: {
    name: '双生冥虎',
    icon: 'icon:portrait-demon-twin-tiger',
    hint: '双虎轮流为彼此施加护体，刀剑术法都难伤其身。可先驱散护体，或转攻另一只冥虎。',
  },
  bloodPython: {
    name: '血河妖蟒',
    icon: 'icon:portrait-demon-blood-python',
    hint: '妖蟒气血绵长，每四回合盘身，下一回合扫向两位道友。可驱散蓄势，或让同伴防御接应。',
  },
  ironTurtle: {
    name: '铁背玄鼋',
    icon: 'icon:portrait-demon-iron-turtle',
    hint: '铁背坚壳难受刀剑，却挡不住术法。擅长法术的道友主攻玄鼋，其余人先清理随从。',
  },
  mistToad: {
    name: '吞霞灵蟾',
    icon: 'icon:portrait-demon-mist-toad',
    hint: '灵蟾吞霞炼气，寻常术法难以奏效，肉身却不甚坚固。宜以刀剑近身破敌。',
  },
  gildedCorpse: {
    name: '金身尸王',
    icon: 'icon:portrait-manifest-corpse',
    hint: '尸王金身不惧刀剑术法，内里气血却已枯竭。能直伤其身的固定伤害最为奏效。',
  },
  shadowMarten: {
    name: '掠影妖貂',
    icon: 'icon:portrait-demon-shadow-marten',
    hint: '妖貂身法奇快，普通攻击容易落空。用主动攻击神通可以稳稳命中。',
  },
} as const satisfies Record<HuntBossId, { name: string; icon: string; hint: string }>;
