import type { Attrs } from '@daoyou/combat-core/types';
import type {
  AdminEnemyExample,
  AdminEnemySimulationInput,
  AdminEnemySimulationResult,
  AdminEnemySimulatorCatalog,
  AdminEnemyTemplate,
} from '@daoyou/contracts/admin/enemy-simulator';
import { loadEnemyCatalog } from '@daoyou/game-content/combat/enemies';
import {
  INVASION_ENEMY_REVISION,
  invasionEnemyCatalog,
} from '@daoyou/game-content/invasion';
import type {
  EnemyCatalog,
  EnemySpawn,
} from '@daoyou/game-domain/combat/enemies';
import {
  enemyStatBounds,
  generateEnemy,
} from '@daoyou/game-rules/combat/enemies';
import { compileInvasionEncounter } from '@daoyou/game-rules/invasion';

const { catalog: registered } = invasionEnemyCatalog(INVASION_ENEMY_REVISION);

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
    templates: registered.templates.map((template) =>
      expandTemplate(registered, template),
    ),
    kits: registered.kits,
    statTraits: registered.statTraits ?? {},
    trainingProfiles: registered.trainingProfiles ?? {},
    formations: [
      { id: 0, label: '裂阵' },
      { id: 1, label: '蚀灵' },
      { id: 2, label: '混编' },
    ],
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
    scale: input.scale,
    set: input.set,
    bindings: { protected: 'simulation.ally' },
  };
  const bounds = enemyStatBounds(catalog, spawn);
  const variants = (template.variants ?? []).filter(
    ({ id }) => !input.variantId || input.variantId === id,
  );
  const kitIds = new Set([
    ...(template.loadout?.fixed ?? []),
    ...(template.loadout?.pool?.entries.map(({ id }) => id) ?? []),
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
    input.formation,
    input.seed,
    INVASION_ENEMY_REVISION,
    { explain: true },
  );
  const units = encounter.units;
  const skillIds = new Set(
    units.flatMap((unit) => [...(unit.skills ?? []), ...(unit.passives ?? [])]),
  );
  return {
    kind: 'invasion',
    revision: registered.revision,
    statTraits: registered.statTraits ?? {},
    seed: input.seed,
    realm: input.realm,
    wave: input.wave,
    formation: input.formation,
    totalHp: units.reduce((total, unit) => total + unit.attrs.maxHp, 0),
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
