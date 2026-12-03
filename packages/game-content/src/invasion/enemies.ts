import { roundEscalation } from '../combat/enemies/abilities.js';
import { loadEnemyCatalog } from '../combat/enemies/catalog.js';
import {
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '../combat/enemies/kits.js';
import raw from './data/enemies.json' with { type: 'json' };
import { loadInvasionFormations } from './formation.js';

const pressure = roundEscalation(
  'invasion.pressure',
  '魔势',
  '魔势将至·第 25 回合起每回合增伤 15%',
  24,
  0.15,
);
const catalog = loadEnemyCatalog(
  {
    ...raw,
    kits: [...STANDARD_ENEMY_KITS, ...raw.kits],
  },
  {
    skills: [...STANDARD_ENEMY_DEFINITIONS.skills, ...pressure.skills],
    statuses: [...STANDARD_ENEMY_DEFINITIONS.statuses, ...pressure.statuses],
  },
  'invasion/data/enemies.json',
);

const formations = loadInvasionFormations(catalog);

export const INVASION_ENEMY_REVISION = catalog.revision;
export function invasionEnemyCatalog(revision: string) {
  if (revision !== catalog.revision)
    throw new Error(`未知古魔敌人内容版本：${revision}`);
  return { catalog, formations };
}
