import type { RealmType } from '@daoyou/constants/realms';
import type { BreakthroughChallengeId } from '@daoyou/game-domain/combat/challenges';
import { loadCombatDefinitions } from '../sects/asset-combat.js';
import skillData from './data/breakthrough-skills.json' with { type: 'json' };

// 固定在当前大境界圆满的预算；不随挑战者的装备、心法或灵兽上涨。
export const BREAKTHROUGH_CHALLENGES = {
  foundation_qi: {
    title: '伏息筑基',
    name: '伏息石蟾',
    fromRealm: '炼气',
    budget: { rounds: 4.2, output: 0.76 },
    turns: ['attack', 'breakthrough.stale-breath', 'defend'],
    passives: [],
  },
  core_condensation: {
    title: '离火凝丹',
    name: '离火丹螭',
    fromRealm: '筑基',
    budget: { rounds: 4.8, output: 0.82 },
    turns: ['breakthrough.furnace-flame', 'attack', 'defend'],
    passives: [],
  },
  heart_demon_nascent: {
    title: '心魔劫',
    name: '照妄影',
    fromRealm: '金丹',
    budget: { rounds: 5.4, output: 0.9 },
    turns: ['breakthrough.delusion', 'attack', 'breakthrough.delusion'],
    passives: ['breakthrough.obsession'],
  },
  tribulation_deity: {
    title: '化神之扰',
    name: '叩神雷鹤',
    fromRealm: '元婴',
    budget: { rounds: 5.8, output: 0.92 },
    turns: ['attack', 'breakthrough.thunder-wings', 'defend'],
    passives: [],
  },
  law_insight_void: {
    title: '法则试锋',
    name: '缚虚断碑',
    fromRealm: '化神',
    budget: { rounds: 6.3, output: 0.98 },
    turns: ['attack', 'breakthrough.rift', 'attack'],
    passives: [],
  },
  tribulation_body: {
    title: '雷劫淬体',
    name: '负岳雷鼋',
    fromRealm: '炼虚',
    budget: { rounds: 6.6, output: 1 },
    turns: ['attack', 'breakthrough.mountain-strike', 'defend'],
    passives: ['breakthrough.thunder-shell'],
  },
  inner_demon_grand: {
    title: '大执念劫',
    name: '抱匣枯猿',
    fromRealm: '合体',
    budget: { rounds: 7, output: 1.02 },
    turns: ['breakthrough.empty-casket', 'attack', 'attack'],
    passives: [],
  },
  heavenly_tribulation_final: {
    title: '天劫前奏',
    name: '天衡残钟',
    fromRealm: '大乘',
    budget: { rounds: 7.5, output: 1.06 },
    turns: ['attack', 'breakthrough.heavenly-chime', 'attack'],
    passives: ['breakthrough.last-chime'],
  },
} as const satisfies Record<
  BreakthroughChallengeId,
  {
    title: string;
    name: string;
    fromRealm: RealmType;
    budget: { rounds: number; output: number };
    turns: readonly string[];
    passives: readonly string[];
  }
>;

const definitions = loadCombatDefinitions(skillData, 'combat/data/breakthrough-skills.json', 'breakthrough');
export const BREAKTHROUGH_SKILLS = definitions.skills;
export const BREAKTHROUGH_STATUS_DEFS = definitions.statuses;
