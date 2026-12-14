import {
  enemyRosterSchema,
  type CompiledEnemy,
  type EnemyCatalog,
  type EnemyRoster,
  type EnemySpawn,
  type EnemyStatScale,
} from '@daoyou/game-domain/combat/enemies';
import {
  assembleEnemies,
  draw,
  eligibleVariants,
  findTemplate,
  generateEnemy,
  randomFor,
} from './generator.js';

type RosterInput = Pick<
  EnemySpawn,
  | 'side'
  | 'level'
  | 'seed'
  | 'scale'
  | 'attackReference'
  | 'positiveAttackMargins'
  | 'addKits'
  | 'explain'
> & { unitIdPrefix: string };

const SEARCH_LIMIT = 4096;

export function generateEnemyRoster(
  catalog: EnemyCatalog,
  config: EnemyRoster,
  input: RosterInput,
) {
  const roster = enemyRosterSchema.parse(config);
  const minima = Object.entries(roster.minWithActionTag ?? {});
  const kitTags = new Map(
    minima.length
      ? catalog.kits.map(
          ({ id, actions }) =>
            [id, actions?.flatMap(({ tags }) => tags ?? []) ?? []] as const,
        )
      : [],
  );
  const groups = roster.groups.map((group) => {
    if (!Object.hasOwn(catalog.ranks ?? {}, group.rank))
      throw new Error(`未知编队身份：${group.rank}`);
    const possible = new Set<string>();
    const pool = group.pool.map(({ id, weight }) => {
      const template = findTemplate(catalog, id);
      const variants = eligibleVariants(template, {
        rank: group.rank,
        variantWeights: roster.variantWeights,
      });
      if (!variants.length)
        throw new Error(`编队候选没有可用变体：${group.rank}/${id}`);
      if (minima.length) {
        const loadout = Object.hasOwn(template.rankLoadouts ?? {}, group.rank)
          ? template.rankLoadouts?.[group.rank]
          : template.loadout;
        for (const kit of [
          ...(input.addKits ?? []),
          ...(catalog.ranks?.[group.rank]?.addKits ?? []),
          ...(loadout?.fixed ?? []),
          ...(loadout?.pool?.entries.map((entry) => entry.id) ?? []),
          ...(template.optionalKits?.map(({ id }) => id) ?? []),
          ...variants.flatMap((variant) => variant?.addKits ?? []),
        ]) {
          for (const tag of kitTags.get(kit) ?? []) possible.add(tag);
        }
      }
      return { id, weight, variants };
    });
    return { ...group, pool, possible };
  });

  const positions = groups
    .flatMap(({ rank, count, pool, scale, possible }) => {
      const selectedScale = { ...input.scale };
      for (const [key, factor] of Object.entries(scale ?? {})) {
        const stat = key as keyof EnemyStatScale;
        selectedScale[stat] = (selectedScale[stat] ?? 1) * factor;
      }
      return Array.from({ length: count }, () => ({
        rank,
        pool,
        scale: selectedScale,
        possible,
      }));
    })
    .map(({ rank, pool, scale, possible }, slot) => {
      const spawnKey = `${input.unitIdPrefix}.${slot}`;
      const ordered = draw(
        pool,
        pool.length,
        randomFor(input.seed, spawnKey, 'template'),
      );
      const candidates = ordered.flatMap(({ id, variants }) => {
        const weighted = variants.filter((variant) => variant !== undefined);
        const orderedVariants = weighted.length
          ? draw(
              weighted,
              weighted.length,
              randomFor(input.seed, spawnKey, `variants:${id}`),
            )
          : [undefined];
        return orderedVariants.map((variant) => ({
          id,
          variantId: variant?.id,
        }));
      });
      return {
        rank,
        scale,
        possible,
        spawnKey,
        candidates,
        sampled: new Map<string, { entry: CompiledEnemy; tags: string[] }>(),
      };
    });
  const copies = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const limits = Object.entries(roster.maxWithActionTag ?? {});
  const requirements = minima.map(([tag, minimum]) => {
    let remaining = 0;
    const suffix = positions
      .map(({ possible }) => possible.has(tag))
      .reverse()
      .map((canProvide) => {
        remaining += Number(canProvide);
        return remaining;
      })
      .reverse();
    return { tag, minimum, suffix };
  });
  const entries: CompiledEnemy[] = [];
  let attempts = 0;
  let rejected = 0;

  function fill(slot: number): boolean {
    if (
      requirements.some(
        ({ tag, minimum, suffix }) =>
          (tagCounts.get(tag) ?? 0) + (suffix[slot] ?? 0) < minimum,
      )
    )
      return false;
    if (slot === positions.length) return true;
    const { rank, scale, spawnKey, candidates, sampled } = positions[slot];
    for (const { id, variantId } of candidates) {
      if (++attempts > SEARCH_LIMIT) throw new Error('编队候选搜索超出上限');
      const count = copies.get(id) ?? 0;
      if (count >= (roster.maxCopies ?? positions.length)) {
        rejected += 1;
        continue;
      }
      const key = `${id}:${variantId ?? ''}`;
      let sample = sampled.get(key);
      if (!sample) {
        const entry = generateEnemy(catalog, {
          ...input,
          scale,
          unitId: spawnKey,
          spawnKey,
          slot,
          templateId: id,
          rank,
          variantId,
          variantWeights: roster.variantWeights,
        });
        const tags = [
          ...new Set(entry.plan.actions.flatMap((action) => action.tags ?? [])),
        ];
        sample = { entry, tags };
        sampled.set(key, sample);
      }
      const { entry, tags } = sample;
      if (
        limits.some(
          ([tag, cap]) =>
            tags.includes(tag) && (tagCounts.get(tag) ?? 0) >= cap,
        )
      ) {
        rejected += 1;
        continue;
      }
      entries.push(entry);
      copies.set(id, count + 1);
      for (const tag of tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      if (fill(slot + 1)) return true;
      for (const tag of tags) tagCounts.set(tag, tagCounts.get(tag)! - 1);
      copies.set(id, count);
      entries.pop();
    }
    return false;
  }

  if (!fill(0)) throw new Error('候选池无法组成满足约束的敌阵');
  return {
    ...assembleEnemies(entries, {
      size: positions.length,
      maxWithActionTag: roster.maxWithActionTag,
    }),
    rejected,
    ...(input.explain && {
      statsTraces: Object.fromEntries(
        entries.map(({ unit, statsTrace }) => [unit.id, statsTrace]),
      ),
    }),
  };
}
