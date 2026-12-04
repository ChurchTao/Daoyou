import type { Attrs } from '@daoyou/combat-core/types';
import type {
  AdminEnemyExample,
  AdminEnemySimulationInput,
  AdminEnemySimulationResult,
  AdminEnemySimulatorCatalog,
  AdminEnemyTemplate,
} from '@daoyou/contracts/admin/enemy-simulator';
import { loadEnemyCatalog } from '@daoyou/game-content/combat/enemies';
import { INVASION_ENEMY_CONTENT } from '@daoyou/game-content/invasion';
import type {
  EnemyCatalog,
  EnemySpawn,
} from '@daoyou/game-domain/combat/enemies';
import {
  enemyStatBounds,
  generateEnemy,
} from '@daoyou/game-rules/combat/enemies';
import { compileInvasionEncounter } from '@daoyou/game-rules/invasion';

const { catalog: registered, roster } = INVASION_ENEMY_CONTENT;

function expandTemplate(catalog: EnemyCatalog, template: AdminEnemyTemplate) {
  return {
    ...template,
    stats:
      typeof template.stats === 'string'
        ? catalog.statProfiles![template.stats]
        : template.stats,
  };
}

export function readEnemySimulatorCatalog(): AdminEnemySimulatorCatalog {
  return {
    revision: registered.revision,
    invasionActionTagNames: roster.actionTagNames,
    templates: registered.templates.map((template) =>
      expandTemplate(registered, template),
    ),
    kits: registered.kits,
    statTraits: registered.statTraits ?? {},
    trainingProfiles: registered.trainingProfiles ?? {},
    ranks: registered.ranks ?? {},
  };
}

function observedStats(entries: readonly AdminEnemyExample[]) {
  const attrs = entries[0].unit.attrs;
  const min = { ...attrs };
  const max = { ...attrs };
  const mean = { ...attrs };
  for (const key of Object.keys(attrs) as Array<keyof Attrs>) {
    let sum = 0;
    for (const { unit } of entries) {
      const value = unit.attrs[key];
      min[key] = Math.min(min[key], value);
      max[key] = Math.max(max[key], value);
      sum += value;
    }
    mean[key] = sum / entries.length;
  }
  return { min, max, mean };
}

function sampleEnemies(
  input: Exclude<AdminEnemySimulationInput, { kind: 'invasion' }>,
): AdminEnemySimulationResult {
  const catalog =
    input.kind === 'template'
      ? registered
      : loadEnemyCatalog(
          {
            formatVersion: 1,
            revision: 'admin-draft',
            statProfiles: registered.statProfiles,
            statTraits: registered.statTraits,
            trainingCurves: registered.trainingCurves,
            trainingProfiles: registered.trainingProfiles,
            ranks: registered.ranks,
            kits: registered.kits,
            templates: [JSON.parse(input.templateJson)],
          },
          {
            skills: [...registered.skillDefs.values()],
            statuses: [...registered.statusDefs.values()],
          },
          '自定义模板',
        );
  const template =
    input.kind === 'template'
      ? catalog.templates.find(({ id }) => id === input.templateId)
      : catalog.templates[0];
  if (!template) throw new Error('所选模板不存在，请刷新模板目录');

  const spawn: EnemySpawn = {
    templateId: template.id,
    unitId: 'sample.0',
    spawnKey: '0',
    side: 1,
    slot: 0,
    level: { min: input.minLevel, max: input.maxLevel },
    seed: input.seed,
    explain: true,
    variantId: input.variantId,
    trainingProfile: input.trainingProfile,
    rank: input.rank,
    scale: input.scale,
    set: input.set,
    bindings: { protected: 'simulation.ally' },
  };
  const bounds = enemyStatBounds(catalog, spawn);
  const variants = (template.variants ?? []).filter(
    ({ id, ranks }) =>
      (!input.variantId || input.variantId === id) &&
      (!ranks || (input.rank && ranks.includes(input.rank))),
  );
  const rankLoadouts = template.rankLoadouts ?? {};
  const loadout =
    input.rank && Object.hasOwn(rankLoadouts, input.rank)
      ? rankLoadouts[input.rank]
      : template.loadout;
  const kitIds = new Set([
    ...(loadout?.fixed ?? []),
    ...(loadout?.pool?.entries.map(({ id }) => id) ?? []),
    ...(template.optionalKits?.map(({ id }) => id) ?? []),
    ...variants.flatMap(({ addKits }) => addKits ?? []),
  ]);
  const skillCounts = new Map<string, number>();
  const variantCounts = new Map(variants.map(({ id }) => [id, 0]));
  const statusIds = new Set<string>();
  for (const kit of catalog.kits) {
    if (!kitIds.has(kit.id)) continue;
    for (const id of kit.passives ?? []) skillCounts.set(id, 0);
    for (const { skill } of kit.actions ?? []) {
      if (skill) skillCounts.set(skill, 0);
    }
    for (const id of catalog.kitStatusIds.get(kit.id) ?? []) statusIds.add(id);
  }

  const entries = Array.from({ length: input.samples }, (_, index) => {
    const { unit, appearance, plan, source, statsTrace } = generateEnemy(
      catalog,
      {
        ...spawn,
        unitId: `sample.${index}`,
        spawnKey: String(index),
      },
    );
    for (const id of new Set([
      ...(unit.skills ?? []),
      ...(unit.passives ?? []),
    ])) {
      skillCounts.set(id, (skillCounts.get(id) ?? 0) + 1);
    }
    if (source.kind === 'template' && source.variantId !== undefined) {
      variantCounts.set(
        source.variantId,
        (variantCounts.get(source.variantId) ?? 0) + 1,
      );
    }
    return { unit, appearance, plan, source, statsTrace };
  });

  return {
    kind: 'sampling',
    revision: catalog.revision,
    statTraits: catalog.statTraits ?? {},
    seed: input.seed,
    template: expandTemplate(catalog, template),
    entries,
    bounds,
    observed: observedStats(entries),
    skills: Array.from(skillCounts.keys(), (id) => catalog.skillDefs.get(id)!),
    statuses: Array.from(statusIds, (id) => catalog.statusDefs.get(id)!),
    skillsFrequency: Array.from(skillCounts, ([id, count]) => ({ id, count })),
    variantsFrequency: Array.from(variantCounts, ([id, count]) => ({
      id,
      count,
    })),
  };
}

export function simulateEnemies(
  input: AdminEnemySimulationInput,
): AdminEnemySimulationResult {
  if (input.kind !== 'invasion') return sampleEnemies(input);

  const encounter = compileInvasionEncounter(
    input.realm,
    input.wave,
    input.seed,
    { explain: true },
  );
  const units = encounter.units;
  const skillIds = new Set(
    units.flatMap((unit) => [...(unit.skills ?? []), ...(unit.passives ?? [])]),
  );
  const totalHp = units.reduce((total, unit) => total + unit.attrs.maxHp, 0);
  const templateCounts = new Map<string, number>();
  const threatCounts = new Map<string, number>();
  const distinct = new Set<string>();
  const count = input.samples ?? 1;
  let hpMin = totalHp;
  let hpMax = totalHp;
  let rejected = 0;
  for (let index = 0; index < count; index++) {
    const sample =
      index === 0
        ? encounter
        : compileInvasionEncounter(
            input.realm,
            input.wave,
            (input.seed + index) >>> 0,
          );
    const hp = sample.units.reduce(
      (total, unit) => total + unit.attrs.maxHp,
      0,
    );
    hpMin = Math.min(hpMin, hp);
    hpMax = Math.max(hpMax, hp);
    rejected += sample.rejected;
    const roster = sample.units.map(({ id }) => {
      const source = sample.sources[id];
      templateCounts.set(source.id, (templateCounts.get(source.id) ?? 0) + 1);
      return source.kind === 'template'
        ? [source.rank, source.id, source.variantId]
        : [source.id];
    });
    distinct.add(JSON.stringify(roster));
    const tags = new Set(
      Object.values(sample.plans).flatMap(({ actions }) =>
        actions.flatMap(({ tags }) => tags ?? []),
      ),
    );
    for (const tag of tags)
      threatCounts.set(tag, (threatCounts.get(tag) ?? 0) + 1);
  }
  const frequency = (tally: Map<string, number>) =>
    Array.from(tally, ([id, count]) => ({ id, count })).sort(
      (a, b) => b.count - a.count,
    );
  return {
    kind: 'invasion',
    revision: registered.revision,
    statTraits: registered.statTraits ?? {},
    seed: input.seed,
    realm: input.realm,
    wave: input.wave,
    totalHp,
    waveScale: encounter.waveScale,
    stageFrom: encounter.stageFrom,
    rosterSamples: {
      count,
      distinct: distinct.size,
      hpMin,
      hpMax,
      rejected,
      templates: frequency(templateCounts),
      threats: frequency(threatCounts),
    },
    entries: units.map((unit) => ({
      unit,
      appearance: encounter.appearances[unit.id],
      plan: encounter.plans[unit.id],
      source: encounter.sources[unit.id],
      statsTrace: encounter.statsTraces?.[unit.id],
    })),
    skills: encounter.skills.filter(({ id }) => skillIds.has(id)),
    statuses: encounter.statusDefs.filter(
      ({ id }) => !id.startsWith('invasion.card.'),
    ),
  };
}
