import type { RealmStage, RealmType } from '@daoyou/constants/realms';
import type { GenderType } from '../character.js';
import type { ItemGrant } from '../items/inventory.js';

export const INVASION_NODE_ID = 'SAT_TN_INVASION';
export const INVASION_PATH = '/game/ancient-demon-invasion';
export const INVASION_ROUND_LIMIT = 30;
export const INVASION_WAVE_NAMES = ['先锋', '头目', '大王'] as const;
export const INVASION_CARDS = [
  'assault',
  'guard',
  'healing',
  'focus',
  'shield',
  'haste',
  'execution',
  'clarity',
  'lastStand',
  'beastFury',
  'beastWard',
] as const;
export type InvasionCard = (typeof INVASION_CARDS)[number];
export const INVASION_CARD_COPY: Record<
  InvasionCard,
  { name: string; effect: string }
> = {
  assault: { name: '破军', effect: '自身物理、法术伤害提高 12%' },
  guard: { name: '镇岳', effect: '自身受到的物理、法术伤害降低 12%' },
  healing: { name: '回春', effect: '自身施放的治疗效果提高 20%' },
  focus: { name: '凝神', effect: '自身神通法力消耗降低 20%' },
  shield: { name: '护心', effect: '开场获得气血上限 18% 的护盾，持续 3 回合' },
  haste: { name: '疾行', effect: '前 3 回合自身速度提高 20%' },
  execution: {
    name: '斩邪',
    effect: '对气血低于 30% 的目标造成的伤害提高 25%',
  },
  clarity: { name: '明心', effect: '抵消一次原本会命中自身的敌方封印' },
  lastStand: { name: '背水', effect: '第 8 回合起，自身造成的伤害提高 30%' },
  beastFury: {
    name: '灵牙',
    effect: '自身在场且未倒地时，自己的出战灵兽造成的伤害提高 20%',
  },
  beastWard: {
    name: '护灵',
    effect: '自身在场且未倒地时，自己的出战灵兽受到的伤害降低 20%',
  },
};
export type InvasionResources = {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
};
export type InvasionReward = {
  cultivationExp: number;
  spiritStones: number;
  insight: number;
  drops: ItemGrant[];
};
export type InvasionRewardSummary = InvasionReward & {
  lastWave?: { wave: number; reward: InvasionReward };
};
export type InvasionMember = {
  userId: string;
  cultivatorId: string;
  name: string;
  title: string | null;
  gender: GenderType;
  realm: RealmType;
  realmStage: RealmStage;
};
export type InvasionCards = Partial<Record<InvasionCard, number>>;
export type InvasionPhase =
  'assembling' | 'launching' | 'battle' | 'rest' | 'finished';
export type InvasionBattle = {
  teamId: string;
  wave: number;
  endsAt: number;
};
