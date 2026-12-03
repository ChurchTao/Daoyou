import {
  ENEMY_TRAINING_STATS,
  type EnemyStatValues,
} from '@daoyou/game-domain/combat/enemies';
import { roundEscalation } from '../combat/enemies/abilities.js';
import { loadEnemyCatalog } from '../combat/enemies/catalog.js';
import panelTraits from '../combat/enemies/data/panel-traits.v1.json' with { type: 'json' };
import training from '../combat/enemies/data/training.json' with { type: 'json' };
import {
  STANDARD_ENEMY_DEFINITIONS,
  STANDARD_ENEMY_KITS,
} from '../combat/enemies/kits.js';
import {
  PANEL_HEALING_KITS,
  PANEL_HEALING_SKILL,
  RANDOM_ENEMY_KITS,
} from '../combat/enemies/random-kits.js';
import raw from './data/enemies.json' with { type: 'json' };
import random from './data/enemies.v3.json' with { type: 'json' };
import panelVariants from './data/panel-variants.v4.json' with { type: 'json' };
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

const randomPack = {
  ...training,
  ...random,
  kits: [...basePack.kits, ...RANDOM_ENEMY_KITS],
  statTraits: { ...training.statTraits, ...random.statTraits },
};
const randomCatalog = loadEnemyCatalog(
  randomPack,
  definitions,
  'invasion/data/enemies.v3.json',
);

const variantPools = new Map(Object.entries(panelVariants));
for (const id of variantPools.keys())
  if (!random.templates.some((template) => template.id === id))
    throw new Error(`古魔面板变体模板不存在：${id}`);
const traitNames = new Map(
  Object.entries(panelTraits).map(([id, trait]) => [id, trait.name]),
);
const demonic = random.statProfiles.demonic;
const earlySealResistance = [
  [10, 10],
  [30, 30],
  ...demonic.curves.sealResist.slice(2),
];
const v4Demonic = {
  ...demonic,
  curves: { ...demonic.curves, sealResist: earlySealResistance },
};
const panelCatalog = loadEnemyCatalog(
  {
    ...randomPack,
    revision: 'invasion-enemies.v4',
    statProfiles: {
      demonic: v4Demonic,
      mender: {
        ...v4Demonic,
        base: { ...v4Demonic.base, healPower: 75 },
        curves: {
          ...v4Demonic.curves,
          healPower: [
            [10, 18],
            [30, 38],
            [50, 75],
            [90, 120],
            [130, 175],
            [170, 235],
          ],
        },
      },
    },
    statTraits: { ...training.statTraits, ...panelTraits },
    kits: [...randomPack.kits, ...PANEL_HEALING_KITS],
    templates: random.templates.map((template) => ({
      ...template,
      ...(template.id === 'healer' && {
        stats: 'mender',
        loadout: { fixed: ['panel-limited-heal', 'fire-bolt'] },
      }),
      variants: [
        ...template.variants.map((variant) =>
          template.id === 'healer' && variant.id === 'veteran'
            ? { ...variant, addKits: ['panel-repeated-heal'] }
            : variant,
        ),
        ...(variantPools.get(template.id) ?? []).map((variant) => ({
          ...variant,
          name: traitNames.get(variant.id),
          traits: [variant.id],
        })),
      ],
    })),
  },
  { ...definitions, skills: [...definitions.skills, PANEL_HEALING_SKILL] },
  'invasion/data/panel-variants.v4.json',
);
const randomRevisions = new Map(
  [randomCatalog, panelCatalog].map((catalog) => [
    catalog.revision,
    { catalog, roster: loadInvasionRoster(catalog) },
  ]),
);

export const INVASION_ENEMY_REVISION = panelCatalog.revision;
export function invasionEnemyCatalog(revision: string) {
  const content = randomRevisions.get(revision) ?? revisions.get(revision);
  if (!content) throw new Error(`未知古魔敌人内容版本：${revision}`);
  return content;
}
