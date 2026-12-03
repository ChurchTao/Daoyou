import {
  ENEMY_TRAINING_STATS,
  type EnemyStatValues,
} from '@daoyou/game-domain/combat/enemies';
import { roundEscalation } from '../combat/enemies/abilities.js';
import { loadEnemyCatalog } from '../combat/enemies/catalog.js';
import training from '../combat/enemies/data/training.json' with { type: 'json' };
import {
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '../combat/enemies/kits.js';
import { RANDOM_ENEMY_KITS } from '../combat/enemies/random-kits.js';
import raw from './data/enemies.json' with { type: 'json' };
import random from './data/enemies.v3.json' with { type: 'json' };
import { loadInvasionFormations } from './formation.js';
import { loadInvasionRoster } from './roster.js';

const pressure = roundEscalation(
  'invasion.pressure',
  '魔势',
  '魔势将至·第 25 回合起每回合增伤 15%',
  24,
  0.15,
);
const definitions = {
  skills: [...STANDARD_ENEMY_DEFINITIONS.skills, ...pressure.skills],
  statuses: [...STANDARD_ENEMY_DEFINITIONS.statuses, ...pressure.statuses],
};
const basePack = { ...raw, kits: [...STANDARD_ENEMY_KITS, ...raw.kits] };
const legacyCatalog = loadEnemyCatalog(
  basePack,
  definitions,
  'invasion/data/enemies.json',
);
const specialties = new Map([
  ['physical', 'physical-training'],
  ['brute', 'physical-training'],
  ['minion-physical', 'physical-training'],
  ['spell', 'spell-training'],
  ['minion-spell', 'spell-training'],
]);
const statProfiles = Object.fromEntries(
  Object.entries(basePack.statProfiles).map(([id, profile]) => {
    const base: EnemyStatValues = { ...profile.base };
    for (const stat of ENEMY_TRAINING_STATS) delete base[stat];
    return [id, { ...profile, base }];
  }),
);
const catalog = loadEnemyCatalog(
  {
    ...basePack,
    ...training,
    revision: 'invasion-enemies.v2',
    statProfiles,
    statTraits: { ...raw.statTraits, ...training.statTraits },
    templates: raw.templates.map((template) => {
      const specialty = specialties.get(template.id);
      return {
        ...template,
        trainingProfile: ['minion-physical', 'minion-spell'].includes(
          template.id,
        )
          ? 'minion'
          : 'elite',
        traits: [...(template.traits ?? []), ...(specialty ? [specialty] : [])],
      };
    }),
  },
  definitions,
  'invasion-enemies.v2',
);

const revisions = new Map(
  [legacyCatalog, catalog].map((catalog) => [
    catalog.revision,
    { catalog, formations: loadInvasionFormations(catalog) },
  ]),
);

const randomCatalog = loadEnemyCatalog(
  {
    ...training,
    ...random,
    kits: [...basePack.kits, ...RANDOM_ENEMY_KITS],
    statTraits: { ...training.statTraits, ...random.statTraits },
  },
  definitions,
  'invasion/data/enemies.v3.json',
);
const randomContent = {
  catalog: randomCatalog,
  roster: loadInvasionRoster(randomCatalog),
};

export const INVASION_ENEMY_REVISION = randomCatalog.revision;
export function invasionEnemyCatalog(revision: string) {
  if (revision === INVASION_ENEMY_REVISION) return randomContent;
  const content = revisions.get(revision);
  if (!content) throw new Error(`未知古魔敌人内容版本：${revision}`);
  return content;
}
