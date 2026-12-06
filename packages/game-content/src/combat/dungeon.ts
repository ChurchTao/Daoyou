import type { DungeonTemplate } from '@daoyou/game-domain/combat/challenges';
import { DUNGEON_ENEMY_PACK } from './dungeon-enemies.js';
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
    revision: 'mystery-v1',
    kits: [],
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
  { skills: [], statuses: [] },
  '探秘守敌',
);
