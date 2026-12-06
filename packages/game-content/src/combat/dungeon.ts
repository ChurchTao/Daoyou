import type { DungeonTemplate } from '@daoyou/game-domain/combat/challenges';
import { DUNGEON_ENEMY_PACK } from './dungeon-enemies.js';
import { DUEL_DEFINITIONS, DUEL_KITS } from './enemies/duel-arts.js';
import { CHARGED_SPELL_KIT } from './enemies/kits.js';
import {
  STANDARD_ENEMY_SKILLS,
  STANDARD_ENEMY_STATUSES,
} from './enemies/abilities.js';
import { loadEnemyCatalog } from './enemies/catalog.js';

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

export const DUNGEON_ENEMIES = loadEnemyCatalog(
  {
    formatVersion: 1,
    revision: 'mystery-v2',
    kits: [
      ...DUEL_KITS,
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
    skills: [...DUEL_DEFINITIONS.skills, ...STANDARD_ENEMY_SKILLS],
    statuses: [...DUEL_DEFINITIONS.statuses, ...STANDARD_ENEMY_STATUSES],
  },
  '探秘守敌',
);

// 普通遭遇留作喘息。双守卫一前一后，后排只在同伴受伤时提供护持。
export function dungeonEnemyKits(
  template: DungeonTemplate,
  slot: number,
  level: number,
) {
  if (template === 'normal') return level < 41 ? [] : ['measured-bolt'];
  if (template === 'elite') {
    if (slot === 0) return ['windup'];
    return level < 41 ? ['measured-bolt'] : ['measured-bolt', 'screen-partner'];
  }
  if (level < 41) return ['windup'];
  if (level < 81) return ['windup', 'measured-bolt'];
  return ['windup', 'measured-bolt', 'charged-spell'];
}
