import { SeededRng } from '@daoyou/combat-core/rng';
import type { Attrs, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { DEFAULT_ATTRS } from '@daoyou/combat-core/units';
import {
  ENEMY_TRAINING_STATS,
  enemyActionSchema,
  enemyPortraitSchema,
  enemySpawnScale,
  enemyStatValues,
  type CompiledEnemy,
  type EnemyCatalog,
  type EnemyPlacement,
  type EnemySpawn,
  type EnemyStatScale,
  type EnemyStatValues,
} from '@daoyou/game-domain/combat/enemies';

type Weighted = { id: string; weight: number };

function randomFor(seed: number, spawnKey: string, purpose: string): SeededRng {
  let hash = seed ^ 0x811c9dc5;
  for (const char of JSON.stringify([spawnKey, purpose])) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return new SeededRng(hash);
}

function draw<T extends Weighted>(
  entries: readonly T[],
  count: number,
  rng: SeededRng,
): T[] {
  const pool = [...entries].sort((a, b) =>
    a.id < b.id ? -1 : a.id === b.id ? 0 : 1,
  );
  return Array.from({ length: count }, () => {
    let roll = rng.range(
      0,
      pool.reduce((sum, entry) => sum + entry.weight, 0),
    );
    const index = pool.findIndex((entry) => (roll -= entry.weight) < 0);
    return pool.splice(index < 0 ? pool.length - 1 : index, 1)[0];
  });
}

function panel(values: EnemyStatValues): Attrs {
  const result = { ...DEFAULT_ATTRS, ...enemyStatValues.parse(values) };
  for (const key of [
    'critRate',
    'spellCritRate',
    'physicalFuryRate',
  ] as const) {
    if (result[key] > 1) throw new Error(`敌人概率属性超出范围：${key}`);
  }
  result.maxHp = Math.round(result.maxHp);
  result.maxMp = Math.round(result.maxMp);
  if (result.maxHp < 1) throw new Error('敌人气血上限不足');
  result.hp = result.maxHp;
  result.mp = result.maxMp;
  return result;
}

function compileLoadout(
  catalog: EnemyCatalog,
  kitIds: readonly string[],
  placement: EnemyPlacement,
  context?: Pick<EnemySpawn, 'tactics'>,
) {
  const kits = [...new Set(kitIds)].map((id) => {
    const kit = catalog.kits.find((entry) => entry.id === id);
    if (!kit) throw new Error(`未知敌人技能包：${id}`);
    return kit;
  });
  const actions = kits
    .flatMap((kit) =>
      (kit.actions ?? []).flatMap(({ optIn, ...action }) => {
        const key = action.id ?? action.skill;
        const adjustment = key && context?.tactics?.[kit.id]?.[key];
        const enabled = adjustment ? adjustment.enabled : undefined;
        if (!(enabled ?? !optIn)) return [];
        if (
          action.target.binding &&
          !Object.hasOwn(placement.bindings ?? {}, action.target.binding)
        ) {
          throw new Error(
            `${placement.unitId} 缺少行动目标绑定：${action.target.binding}`,
          );
        }
        if (!adjustment) return [action];
        for (const id of adjustment.targetStatuses ?? []) {
          if (!catalog.statusDefs.has(id))
            throw new Error(`未知行动目标状态：${id}`);
        }
        return [
          enemyActionSchema.parse({
            ...action,
            maxUses: adjustment.maxUses ?? action.maxUses,
            round:
              adjustment.round === null
                ? undefined
                : (adjustment.round ?? action.round),
            target: {
              ...action.target,
              anyStatus: adjustment.targetStatuses ?? action.target.anyStatus,
            },
          }),
        ];
      }),
    )
    .sort((a, b) => b.priority - a.priority);
  const skills = [
    ...new Set(
      kits.flatMap((kit) =>
        (kit.actions ?? []).flatMap(({ skill }) => (skill ? [skill] : [])),
      ),
    ),
  ];
  const passives = [...new Set(kits.flatMap((kit) => kit.passives ?? []))];
  const statuses = [
    ...new Set(kits.flatMap((kit) => catalog.kitStatusIds.get(kit.id) ?? [])),
  ];
  return {
    skills,
    passives,
    plan: { version: 1 as const, actions, bindings: { ...placement.bindings } },
    skillDefs: [...skills, ...passives].map((id) => catalog.skillDefs.get(id)!),
    statusDefs: statuses.map((id) => catalog.statusDefs.get(id)!),
  };
}

function compileUnit(
  catalog: EnemyCatalog,
  input: EnemyPlacement & { name: string; portrait: string; level: number },
  values: EnemyStatValues,
  kitIds: readonly string[],
  source: CompiledEnemy['source'],
  context?: Pick<EnemySpawn, 'tactics'>,
): CompiledEnemy {
  if (
    !input.unitId ||
    !Number.isInteger(input.slot) ||
    input.slot < 0 ||
    (input.side !== 0 && input.side !== 1)
  )
    throw new Error('敌人入场位置无效');
  const compiled = compileLoadout(catalog, kitIds, input, context);
  return {
    unit: {
      id: input.unitId,
      name: input.name,
      kind: 'npc',
      side: input.side,
      slot: input.slot,
      level: input.level,
      attrs: panel(values),
      skills: compiled.skills,
      passives: compiled.passives,
    },
    appearance: { icon: enemyPortraitSchema.parse(input.portrait) },
    plan: compiled.plan,
    skills: compiled.skillDefs,
    statusDefs: compiled.statusDefs,
    source,
    appliedKits: [...new Set(kitIds)],
  };
}

export function resolveCharacter(
  catalog: EnemyCatalog,
  input: EnemyPlacement & { characterId: string; presetId?: string },
): CompiledEnemy {
  const character = catalog.characters?.find(
    ({ id }) => id === input.characterId,
  );
  if (!character) throw new Error(`未知固定角色：${input.characterId}`);
  const presetId = input.presetId ?? character.defaultPreset;
  const preset =
    Object.hasOwn(character.presets, presetId) && character.presets[presetId];
  if (!preset) throw new Error(`未知角色预设：${character.id}.${presetId}`);
  return compileUnit(
    catalog,
    {
      ...input,
      name: character.name,
      portrait: character.portrait,
      level: preset.level,
    },
    preset.stats,
    preset.kits ?? [],
    {
      kind: 'character',
      id: character.id,
      revision: catalog.revision,
      presetId,
    },
  );
}

type EnemyTemplate = EnemyCatalog['templates'][number];
type EnemyVariant = NonNullable<EnemyTemplate['variants']>[number];

function findTemplate(catalog: EnemyCatalog, id: string): EnemyTemplate {
  const template = catalog.templates.find((entry) => entry.id === id);
  if (!template) throw new Error(`未知怪物模板：${id}`);
  return template;
}

function levelRange(input: EnemySpawn['level']) {
  const range = typeof input === 'number' ? { min: input, max: input } : input;
  if (
    !Number.isInteger(range.min) ||
    !Number.isInteger(range.max) ||
    range.min < 0 ||
    range.max > 180 ||
    range.min > range.max
  ) {
    throw new Error('怪物生成等级无效');
  }
  return range;
}

function eligibleVariants(template: EnemyTemplate, variantId?: string) {
  const variants = template.variants ?? [];
  if (variantId === undefined) return variants.length ? variants : [undefined];
  const variant = variants.find(({ id }) => id === variantId);
  if (!variant) throw new Error(`未知怪物变体：${variantId}`);
  return [variant];
}

export function generateEnemy(
  catalog: EnemyCatalog,
  input: EnemySpawn,
): CompiledEnemy {
  const template = findTemplate(catalog, input.templateId);
  if (
    !Number.isInteger(input.seed) ||
    input.seed < 0 ||
    input.seed > 0xffffffff ||
    !input.spawnKey
  ) {
    throw new Error('怪物生成种子或位置键无效');
  }
  const { min, max } = levelRange(input.level);
  const rng = (purpose: string) =>
    randomFor(input.seed, input.spawnKey, purpose);
  const level =
    min === max ? min : Math.floor(rng('level').range(min, max + 1));
  const variants = eligibleVariants(template, input.variantId);
  const variant =
    variants.length === 1
      ? variants[0]
      : draw(template.variants!, 1, rng('variant'))[0];
  const kitIds = [
    ...(template.loadout?.fixed ?? []),
    ...(variant?.addKits ?? []),
    ...(input.addKits ?? []),
  ];
  const pool = template.loadout?.pool;
  if (pool)
    kitIds.push(
      ...draw(pool.entries, pool.pick, rng('loadout')).map(({ id }) => id),
    );

  const { values, statsTrace, traits, trainingProfile } = calculateStats(
    catalog,
    template,
    input,
    level,
    variant,
    (stat, spread) => rng(`stat:${stat}`).range(1 - spread, 1 + spread),
    (spread) => Math.floor(rng('training').range(-spread, spread + 1)),
  );
  const result = compileUnit(
    catalog,
    {
      ...input,
      level,
      name: input.name ?? template.name,
      portrait: input.portrait ?? template.portrait,
    },
    values,
    kitIds,
    {
      kind: 'template',
      id: template.id,
      revision: catalog.revision,
      seed: input.seed,
      spawnKey: input.spawnKey,
      ...(variant && { variantId: variant.id }),
      ...(traits.length && { traits }),
      ...(trainingProfile && { trainingProfile }),
    },
    input,
  );
  if (statsTrace) result.statsTrace = statsTrace;
  return result;
}

function trainingAtLevel(
  catalog: EnemyCatalog,
  id: string | undefined,
  level: number,
) {
  if (id === undefined) return;
  const profiles = catalog.trainingProfiles ?? {};
  if (!Object.hasOwn(profiles, id)) throw new Error(`未知修炼档位：${id}`);
  const profile = profiles[id];
  const curves = catalog.trainingCurves ?? {};
  if (!Object.hasOwn(curves, profile.curve))
    throw new Error(`未知修炼曲线：${profile.curve}`);
  const { points, cap } = curves[profile.curve];
  const index = points.findIndex(([anchor]) => anchor >= level);
  const [highLevel, high] = points[index] ?? points.at(-1)!;
  const [lowLevel, low] = index > 0 ? points[index - 1] : [highLevel, high];
  const baseline =
    index > 0
      ? low + ((high - low) * (level - lowLevel)) / (highLevel - lowLevel)
      : high;
  return { profile, baseline, cap };
}

function calculateStats(
  catalog: EnemyCatalog,
  template: EnemyTemplate,
  input: Pick<
    EnemySpawn,
    | 'basis'
    | 'attackReference'
    | 'scale'
    | 'set'
    | 'explain'
    | 'addTraits'
    | 'trainingProfile'
  >,
  level: number,
  variant: EnemyVariant | undefined,
  variationFactor: (stat: keyof EnemyStatValues, spread: number) => number,
  trainingOffset: (spread: number) => number,
) {
  const profile =
    typeof template.stats === 'string'
      ? catalog.statProfiles![template.stats]
      : template.stats;
  const values = { ...profile.base };
  for (const [key, amount] of Object.entries(profile.growth ?? {})) {
    const stat = key as keyof EnemyStatValues;
    values[stat] = Math.max(
      0,
      (values[stat] ?? DEFAULT_ATTRS[stat]) +
        amount * (level - profile.referenceLevel),
    );
  }
  Object.assign(values, enemyStatValues.parse(input.basis ?? {}));
  const trainingProfile = input.trainingProfile ?? template.trainingProfile;
  const training = trainingAtLevel(catalog, trainingProfile, level);
  if (training) {
    for (const stat of ENEMY_TRAINING_STATS)
      values[stat] = training.baseline * training.profile.scale;
  }
  const grown = input.explain ? { ...values } : undefined;
  const traits = [
    ...new Set([
      ...(template.traits ?? []),
      ...(variant?.traits ?? []),
      ...(input.addTraits ?? []),
    ]),
  ];
  const traitScales = traits.map((id) => {
    if (!Object.hasOwn(catalog.statTraits ?? {}, id))
      throw new Error(`未知面板特色：${id}`);
    return catalog.statTraits![id].scale;
  });
  const scales: Array<EnemyStatScale | undefined> = [
    ...traitScales,
    template.scale,
    variant?.scale,
    enemySpawnScale.parse(input.scale ?? {}),
  ];
  // Combine factors before applying them so a single final rounding defines the resulting panel.
  const keys = new Set(
    scales.flatMap((scale) => Object.keys(scale ?? {})) as Array<
      keyof EnemyStatScale
    >,
  );
  const multipliers = Object.fromEntries(
    [...keys].map((stat) => [
      stat,
      scales.reduce((factor, scale) => factor * (scale?.[stat] ?? 1), 1),
    ]),
  );
  for (const [stat, multiplier] of Object.entries(multipliers)) {
    if (stat === 'physicalAttackMargin' || stat === 'magicAttackMargin') {
      const physical = stat === 'physicalAttackMargin';
      const attack = physical ? 'physicalAtk' : 'magicAtk';
      const reference = (input.attackReference ?? profile.attackReference)?.[
        physical ? 'physical' : 'magic'
      ];
      if (
        reference === undefined ||
        !Number.isFinite(reference) ||
        reference < 0
      ) {
        throw new Error(`缺少有效的参考防御：${stat}`);
      }
      values[attack] =
        reference +
        ((values[attack] ?? DEFAULT_ATTRS[attack]) - reference) * multiplier;
    }
  }
  for (const [key, multiplier] of Object.entries(multipliers)) {
    if (key === 'physicalAttackMargin' || key === 'magicAttackMargin') continue;
    const stat = key as keyof EnemyStatValues;
    values[stat] = (values[stat] ?? DEFAULT_ATTRS[stat]) * multiplier;
  }
  const scaled = grown && { ...values };
  const locked = enemyStatValues.parse(input.set ?? {});
  for (const [key, spread] of Object.entries(template.variance ?? {})) {
    const stat = key as keyof EnemyStatValues;
    if (locked[stat] === undefined && spread > 0) {
      values[stat] =
        (values[stat] ?? DEFAULT_ATTRS[stat]) * variationFactor(stat, spread);
    }
  }
  const spread = training?.profile.variation ?? 0;
  const offset = spread > 0 ? trainingOffset(spread) : 0;
  if (training && offset) {
    for (const stat of ENEMY_TRAINING_STATS) values[stat]! += offset;
  }
  const sampled = grown && { ...values };
  if (training) {
    for (const stat of ENEMY_TRAINING_STATS)
      values[stat] = Math.round(
        Math.min(training.cap, Math.max(0, values[stat]!)),
      );
  }
  Object.assign(values, locked);
  for (const stat of [
    'maxHp',
    'maxMp',
    'physicalAtk',
    'magicAtk',
    'physicalDef',
    'magicDef',
    'speed',
  ] as const) {
    if (values[stat] !== undefined) values[stat] = Math.round(values[stat]);
  }
  return {
    values,
    traits,
    trainingProfile,
    statsTrace:
      grown && scaled && sampled
        ? {
            reference: { ...profile.base },
            grown,
            scaled,
            sampled,
            locked,
            ...(training &&
              trainingProfile && {
                training: {
                  profile: trainingProfile,
                  name: training.profile.name,
                  curve: training.profile.curve,
                  baseline: training.baseline,
                  rankScale: training.profile.scale,
                  multipliers: Object.fromEntries(
                    ENEMY_TRAINING_STATS.map((stat) => [
                      stat,
                      multipliers[stat] ?? 1,
                    ]),
                  ),
                  offset,
                  cap: training.cap,
                },
              }),
          }
        : undefined,
  };
}

/** Growth and positive scaling are monotone per attribute once a variant is fixed. */
export function enemyStatBounds(
  catalog: EnemyCatalog,
  input: Pick<
    EnemySpawn,
    | 'templateId'
    | 'variantId'
    | 'level'
    | 'basis'
    | 'attackReference'
    | 'addTraits'
    | 'trainingProfile'
    | 'scale'
    | 'set'
  >,
) {
  const template = findTemplate(catalog, input.templateId);
  const { min, max } = levelRange(input.level);
  const panels = eligibleVariants(template, input.variantId).flatMap(
    (variant) =>
      [...new Set([min, max])].flatMap((level) =>
        [-1, 1].map((side) =>
          panel(
            calculateStats(
              catalog,
              template,
              input,
              level,
              variant,
              (_stat, spread) => 1 + side * spread,
              (spread) => side * spread,
            ).values,
          ),
        ),
      ),
  );
  const minAttrs = { ...panels[0] };
  const maxAttrs = { ...panels[0] };
  for (const attrs of panels.slice(1)) {
    for (const key of Object.keys(attrs) as Array<keyof Attrs>) {
      minAttrs[key] = Math.min(minAttrs[key], attrs[key]);
      maxAttrs[key] = Math.max(maxAttrs[key], attrs[key]);
    }
  }
  return { min: minAttrs, max: maxAttrs };
}

type EnemyRosterLimits = {
  size?: number;
  maxWithSkillTag?: Partial<Record<SkillDef['tags'][number], number>>;
  maxWithEffect?: Partial<Record<SkillDef['effects'][number]['type'], number>>;
};

export function assembleEnemies(
  entries: readonly CompiledEnemy[],
  limits: EnemyRosterLimits = {},
) {
  if (limits.size !== undefined && entries.length !== limits.size)
    throw new Error('遭遇编组数量无效');
  for (const [tag, limit] of Object.entries(limits.maxWithSkillTag ?? {})) {
    const count = entries.filter(({ skills }) =>
      skills.some((skill) => skill.tags.some((value) => value === tag)),
    ).length;
    if (count > limit) throw new Error(`遭遇超过技能标签人数上限：${tag}`);
  }
  for (const [type, limit] of Object.entries(limits.maxWithEffect ?? {})) {
    const count = entries.filter(({ skills }) =>
      skills.some((skill) =>
        skill.effects.some((effect) => effect.type === type),
      ),
    ).length;
    if (count > limit) throw new Error(`遭遇超过技能效果人数上限：${type}`);
  }
  const positions = new Set<string>();
  const units = new Map<string, CompiledEnemy['unit']>();
  const characters = new Set<string>();
  const skills = new Map<string, SkillDef>();
  const statusDefs = new Map<string, StatusDef>();

  function merge<T extends { id: string }>(
    target: Map<string, T>,
    definitions: readonly T[],
  ) {
    for (const definition of definitions) {
      const previous = target.get(definition.id);
      if (
        previous &&
        previous !== definition &&
        JSON.stringify(previous) !== JSON.stringify(definition)
      ) {
        throw new Error(`敌人战斗定义冲突：${definition.id}`);
      }
      target.set(definition.id, definition);
    }
  }

  for (const {
    unit,
    source,
    skills: definitions,
    statusDefs: statuses,
  } of entries) {
    const position = `${unit.side}:${unit.slot}`;
    if (positions.has(position) || units.has(unit.id))
      throw new Error(`敌人入场位置或标识重复：${unit.id}`);
    positions.add(position);
    units.set(unit.id, unit);
    if (source.kind === 'character') {
      if (characters.has(source.id))
        throw new Error(`固定角色重复入场：${source.id}`);
      characters.add(source.id);
    }
    merge(skills, definitions);
    merge(statusDefs, statuses);
  }
  for (const { unit, plan } of entries) {
    for (const { target } of plan.actions) {
      if (!target.binding) continue;
      const bound = units.get(plan.bindings[target.binding]);
      if (
        !bound ||
        (target.side === 'self' && bound.id !== unit.id) ||
        (bound.side !== unit.side) !== (target.side === 'enemy')
      ) {
        throw new Error(`敌人行动目标绑定无效：${unit.id}.${target.binding}`);
      }
    }
  }
  return {
    units: [...units.values()],
    appearances: Object.fromEntries(
      entries.map(({ unit, appearance }) => [unit.id, appearance]),
    ),
    plans: Object.fromEntries(entries.map(({ unit, plan }) => [unit.id, plan])),
    sources: Object.fromEntries(
      entries.map(({ unit, source }) => [unit.id, source]),
    ),
    skills: [...skills.values()],
    statusDefs: [...statusDefs.values()],
  };
}
