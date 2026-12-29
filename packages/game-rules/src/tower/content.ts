import type { TowerWeek } from './weekly.js';
import type { RealmType } from '@daoyou/constants/realms';
import { TOWER_STRATEGY_VERSION } from '@daoyou/game-domain/tower';
import { compileTowerStrategy } from './strategy-compiler.js';
import { expandTowerFloor } from './strategy-templates.js';
export { TOWER_SKILLS, TOWER_STATUS_DEFS } from '@daoyou/game-content/tower';
export function compileTowerEncounter(
  realm: RealmType,
  floor: number,
  week: TowerWeek,
  assistantCount = 0,
) {
  return compileTowerStrategy(
    realm,
    expandTowerFloor(week, floor),
    TOWER_STRATEGY_VERSION,
    assistantCount,
  );
}
