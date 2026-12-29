import type { DungeonTemplate } from '@daoyou/game-domain/combat/challenges';
import { loadCombatDefinitions } from '../sects/asset-combat.js';
import pressure from './data/dungeon-pressure.json' with { type: 'json' };
import { DUNGEON_ENEMY_PACK } from './dungeon-enemies.js';
import {
  STANDARD_ENEMY_SKILLS,
  STANDARD_ENEMY_STATUSES,
} from './enemies/abilities.js';
import { loadEnemyCatalog } from './enemies/catalog.js';
import { DUEL_DEFINITIONS, DUEL_KITS } from './enemies/duel-arts.js';
import { CHARGED_SPELL_KIT } from './enemies/kits.js';

export {
  DUNGEON_ENEMY_PACK,
  DungeonEnemyPackShape,
  loadDungeonEnemyPack,
} from './dungeon-enemies.js';

const dungeonIdentities: Record<DungeonTemplate, [string, string]> = {
  normal: ['秘境守卫', 'icon:portrait-puppet'],
  elite: ['秘境精锐', 'icon:portrait-yaoguai'],
  boss: ['秘境镇守', 'icon:portrait-spirit'],
};

const {
  maxHp,
  physicalAtk,
  physicalDef,
  speed,
  magicAtk,
  magicDef,
  hit,
  dodge,
} = DUNGEON_ENEMY_PACK.baselines.炼气;

const surge = loadCombatDefinitions(
  pressure,
  'combat/data/dungeon-pressure.json',
  'mystery',
);

export const DUNGEON_ENEMIES = loadEnemyCatalog(
  {
    formatVersion: 1,
    revision: 'mystery-v3',
    kits: [
      ...DUEL_KITS,
      {
        id: 'surge',
        hint: '第11回合起每四回合聚气，随后以灵潮攻击全体，久战伤害递增。可驱散聚气或优先击倒施术者。',
        statuses: ['mystery.surge.ready'],
        actions: [
          {
            priority: 110,
            skill: 'mystery.surge',
            selfHas: 'mystery.surge.ready',
            target: { side: 'enemy', order: 'rotate', count: 8 },
          },
          {
            priority: 95,
            skill: 'mystery.surge.ready',
            fromRound: 11,
            round: { every: 4, offset: 3 },
            target: { side: 'self' },
          },
        ],
      },
      {
        ...CHARGED_SPELL_KIT,
        hint: '气血低至四成时蓄势一次，下一回合冲击全体。可趁蓄势抢攻，或提前治疗、施加护盾。',
      },
    ],
    templates: Object.entries(dungeonIdentities).map(
      ([id, [name, portrait]]) => ({
        id,
        name,
        portrait,
        stats: {
          referenceLevel: 10,
          base: {
            maxHp,
            physicalAtk,
            physicalDef,
            speed,
            magicAtk,
            magicDef,
            hit,
            dodge,
          },
        },
      }),
    ),
  },
  {
    skills: [
      ...DUEL_DEFINITIONS.skills,
      ...STANDARD_ENEMY_SKILLS,
      ...surge.skills,
    ],
    statuses: [
      ...DUEL_DEFINITIONS.statuses,
      ...STANDARD_ENEMY_STATUSES,
      ...surge.statuses,
    ],
  },
  '探秘守敌',
);

// 普通遭遇留作喘息。双守卫一前一后，后排只在同伴受伤时提供护持。
export function dungeonEnemyKits(
  template: DungeonTemplate,
  slot: number,
  level: number,
  prolonged = false,
) {
  if (template === 'normal') return level < 41 ? [] : ['measured-bolt'];
  const extra = prolonged ? ['surge'] : [];
  if (template === 'elite') {
    if (slot === 0) return ['windup'];
    return level < 41
      ? ['measured-bolt', ...extra]
      : ['measured-bolt', 'screen-partner', ...extra];
  }
  if (level < 41) return ['windup', ...extra];
  if (level < 81) return ['windup', 'measured-bolt', ...extra];
  return ['windup', 'measured-bolt', 'charged-spell', ...extra];
}
