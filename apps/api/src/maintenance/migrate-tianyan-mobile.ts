import {
  TIANYAN_ELEMENTS,
  TIANYAN_MARK_KIND,
  TIANYAN_PATH_ID,
  TIANYAN_SKILL_ID,
  TIANYAN_V6_ID,
  tianyanMarkId,
} from '@daoyou/game-content/sects/tianyan';
import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import {
  projectCharacterDisplaySnapshot,
  rebaseCharacterResources,
} from '@daoyou/game-rules/character/display';
import {
  closeDatabase,
  db,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  appSettings,
  cultivatorAutoStrategies,
  cultivators,
  sectCombatStates,
  sectMemberships,
  sectMeridianLoadouts,
  sectMeridianNodes,
  transferExports,
  transferImportRequests,
} from '@server/lib/drizzle/schema.js';
import { readCharacterCombatBuild } from '@server/lib/repositories/characterLoadoutRepository.js';
import { bumpResourceVersions } from '@server/lib/repositories/playerStateRepository.js';
import { and, eq, inArray, or, sql } from 'drizzle-orm';

const key = 'migration.tianyan_mobile.v1';
const sectId = TIANYAN_V6_ID;
const paths: string[] = Object.values(TIANYAN_PATH_ID);
const liveSkills = new Set<string>(Object.values(TIANYAN_SKILL_ID));
const marks = new Set(TIANYAN_ELEMENTS.map(tianyanMarkId));
const belongsToTianyan = (id: string | undefined) =>
  id?.startsWith('tianyan.') ?? false;
const isRetiredSkill = (id: string | undefined) =>
  !!id && belongsToTianyan(id) && !liveSkills.has(id);

type Rule = AutoStrategy['rules'][number];

function keepRule(rule: Rule, pathId: string): boolean {
  if (rule.action.type === 'skill' && belongsToTianyan(rule.action.skillId)) {
    if (isRetiredSkill(rule.action.skillId) || !paths.includes(pathId))
      return false;
    if (
      rule.action.skillId === TIANYAN_SKILL_ID.Clarity
        ? rule.target === 'lowestHpEnemy'
        : rule.target === 'lowestHpAlly' ||
          (rule.targetScope && rule.targetScope !== 'any')
    )
      return false;
  }
  return rule.conditions.every((condition) => {
    if (condition.type === 'allyHpBelow')
      return !isRetiredSkill(condition.recoverySkillId);
    if (condition.type === 'selfResourceAtLeast')
      return !belongsToTianyan(condition.resourceId);
    if (
      condition.type !== 'selfStatus' &&
      condition.type !== 'targetStatus' &&
      condition.type !== 'allyStatus'
    )
      return true;
    if (
      !belongsToTianyan(condition.kind) &&
      !belongsToTianyan(condition.statusId)
    )
      return true;
    return (
      condition.kind === TIANYAN_MARK_KIND &&
      (!condition.statusId || marks.has(condition.statusId)) &&
      !condition.stacks &&
      !condition.remainingRounds
    );
  });
}

type StrategyCounts = {
  removedRules: number;
  clearedSlots: number;
  resetActiveSlots: number;
};

function migrateBook(
  book: AutoStrategyBook,
  pathId: string,
  counts: StrategyCounts,
): AutoStrategyBook {
  const clean = (slot: AutoStrategy | null) => {
    if (!slot) return null;
    const rules = slot.rules.filter((rule) => keepRule(rule, pathId));
    counts.removedRules += slot.rules.length - rules.length;
    if (rules.length) return { ...slot, rules };
    counts.clearedSlots++;
    return null;
  };
  const slots: AutoStrategyBook['slots'] = [
    clean(book.slots[0]),
    clean(book.slots[1]),
    clean(book.slots[2]),
  ];
  const activeSlot =
    book.activeSlot !== null && slots[book.activeSlot] ? book.activeSlot : null;
  if (activeSlot !== book.activeSlot) counts.resetActiveSlots++;
  return { version: 1, slots, activeSlot };
}

async function migrate(tx: DbTransaction, dryRun: boolean) {
  const [lock] = await tx
    .insert(appSettings)
    .values({ key, value: '' })
    .onConflictDoNothing()
    .returning({ key: appSettings.key });
  if (!lock) return { alreadyApplied: true };
  const now = new Date();
  const memberships = tx
    .select({ id: sectMemberships.id })
    .from(sectMemberships)
    .where(eq(sectMemberships.sectId, sectId));
  const exporting = await tx
    .select({ id: transferExports.id })
    .from(transferExports)
    .innerJoin(
      sectMemberships,
      eq(sectMemberships.cultivatorId, transferExports.cultivatorId),
    )
    .where(
      and(
        eq(transferExports.status, 'pending'),
        eq(sectMemberships.sectId, sectId),
        eq(sectMemberships.status, 'active'),
      ),
    );
  const importing = await tx
    .select({ id: transferImportRequests.id })
    .from(transferImportRequests)
    .where(
      and(
        eq(transferImportRequests.status, 'pending'),
        sql`${transferImportRequests.preview}->>'sectId' = ${sectId}`,
      ),
    );
  const pendingTransfers = {
    exports: exporting.length,
    imports: importing.length,
  };
  if (!dryRun && (pendingTransfers.exports || pendingTransfers.imports))
    throw new Error('请先完成或撤回待审天衍转服申请');

  const matchingLoadouts = and(
    inArray(sectMeridianLoadouts.membershipId, memberships),
    inArray(sectMeridianLoadouts.pathId, paths),
  );
  const depthRows = await tx
    .select({
      depth: sectCombatStates.meridianDepth,
      count: sql<number>`count(*)::int`,
    })
    .from(sectCombatStates)
    .where(inArray(sectCombatStates.membershipId, memberships))
    .groupBy(sectCombatStates.meridianDepth);
  const loadoutIds = tx
    .select({ id: sectMeridianLoadouts.id })
    .from(sectMeridianLoadouts)
    .where(matchingLoadouts);
  const clearedNodes = (
    await tx
      .delete(sectMeridianNodes)
      .where(inArray(sectMeridianNodes.loadoutId, loadoutIds))
  ).rowCount;
  const loadouts = await tx
    .update(sectMeridianLoadouts)
    .set({ revision: sql`${sectMeridianLoadouts.revision} + 1` })
    .where(matchingLoadouts)
    .returning({ pathId: sectMeridianLoadouts.pathId });
  const states = await tx
    .update(sectCombatStates)
    .set({ revision: sql`${sectCombatStates.revision} + 1`, updatedAt: now })
    .where(inArray(sectCombatStates.membershipId, memberships));

  // 策略按角色和流派保存，已离宗角色的备用方案也要处理。
  const strategies = await tx
    .select()
    .from(cultivatorAutoStrategies)
    .where(
      or(
        inArray(cultivatorAutoStrategies.pathId, paths),
        sql`${cultivatorAutoStrategies.strategy}::text LIKE '%tianyan.%'`,
      ),
    );
  const counts: StrategyCounts = {
    removedRules: 0,
    clearedSlots: 0,
    resetActiveSlots: 0,
  };
  let strategiesUpdated = 0;
  const updatedStrategyOwners = new Set<string>();
  const invalidStrategies: { cultivatorId: string; pathId: string }[] = [];
  for (const row of strategies) {
    let book: AutoStrategyBook;
    try {
      book = parseStoredAutoStrategyBook(row.strategy);
    } catch {
      invalidStrategies.push({
        cultivatorId: row.cultivatorId,
        pathId: row.pathId,
      });
      continue;
    }
    const next = migrateBook(book, row.pathId, counts);
    if (JSON.stringify(next) === JSON.stringify(book)) continue;
    await tx
      .update(cultivatorAutoStrategies)
      .set({ strategy: next, updatedAt: now })
      .where(
        and(
          eq(cultivatorAutoStrategies.cultivatorId, row.cultivatorId),
          eq(cultivatorAutoStrategies.pathId, row.pathId),
        ),
      );
    updatedStrategyOwners.add(row.cultivatorId);
    strategiesUpdated++;
  }
  if (!dryRun && invalidStrategies.length)
    throw new Error('天衍战术存档格式异常，请先检查预演的 invalidStrategies');

  const characters = await tx
    .select({ character: cultivators })
    .from(cultivators)
    .innerJoin(
      sectMemberships,
      eq(sectMemberships.cultivatorId, cultivators.id),
    )
    .where(
      and(
        eq(cultivators.status, 'active'),
        eq(sectMemberships.status, 'active'),
        eq(sectMemberships.sectId, sectId),
      ),
    )
    .orderBy(cultivators.id);
  let capsChanged = 0;
  let clippedResources = 0;
  for (const { character } of characters) {
    const {
      id,
      name,
      realm,
      realm_stage,
      vitality,
      strength,
      spirit,
      endurance,
      speed,
      willpower,
    } = character;
    // Vacant condition records initialize to the new caps on their first authoritative read.
    const condition = character.condition as CultivatorCondition;
    if (condition?.resources?.hp && condition.resources.mp) {
      const build = await readCharacterCombatBuild(id, tx);
      const { attrs, effectiveAttributes } = projectCharacterDisplaySnapshot(
        {
          id,
          name,
          realm: realm as Parameters<
            typeof projectCharacterDisplaySnapshot
          >[0]['realm'],
          realm_stage: realm_stage as Parameters<
            typeof projectCharacterDisplaySnapshot
          >[0]['realm_stage'],
          attributes: {
            vitality,
            strength,
            spirit,
            endurance,
            speed,
            willpower,
          },
          condition,
        },
        build,
      );
      if (
        condition.resources.hp.max !== attrs.maxHp ||
        condition.resources.mp.max !== attrs.maxMp
      )
        capsChanged++;
      if (
        condition.resources.hp.current > attrs.maxHp ||
        condition.resources.mp.current > attrs.maxMp
      )
        clippedResources++;
      const next = rebaseCharacterResources(
        condition,
        {
          attrs,
          effectiveAttributes,
          maxHp: attrs.maxHp,
          maxMp: attrs.maxMp,
          recoveryPaused: true,
        },
        now,
        { toxicityPenaltyMultiplier: 1, naturalRecoveryMultiplier: 0 },
      );
      await tx
        .update(cultivators)
        .set({ condition: next })
        .where(eq(cultivators.id, id));
    }
    await bumpResourceVersions(
      tx,
      (
        ['player.sect-combat', 'player.condition', 'player.profile'] as const
      ).map((resourceTopic) => ({
        resourceTopic,
        scope: { kind: 'cultivator', id },
        operation: 'invalidate',
        eventType: key,
      })),
    );
  }

  for (const id of updatedStrategyOwners) {
    if (characters.some(({ character }) => character.id === id)) continue;
    await bumpResourceVersions(tx, [
      {
        resourceTopic: 'player.sect-combat',
        scope: { kind: 'cultivator', id },
        operation: 'invalidate',
        eventType: key,
      },
    ]);
  }

  const result = {
    states: states.rowCount,
    loadoutsByPath: Object.fromEntries(
      paths.map((pathId) => [
        pathId,
        loadouts.filter((loadout) => loadout.pathId === pathId).length,
      ]),
    ),
    clearedNodes,
    strategies: strategies.length,
    strategiesUpdated,
    rules: counts,
    invalidStrategies,
    depthRows,
    pendingTransfers,
    characters: characters.length,
    capsChanged,
    clippedResources,
  };
  await tx
    .update(appSettings)
    .set({ value: JSON.stringify(result), updatedAt: now })
    .where(eq(appSettings.key, key));
  return result;
}

const dryRun = process.argv.includes('--dry-run');
const rollback = new Error('dry-run');
try {
  let result: Awaited<ReturnType<typeof migrate>> | undefined;
  try {
    await db.transaction(async (tx) => {
      result = await migrate(tx, dryRun);
      if (dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  console.log(JSON.stringify({ dryRun, ...result }));
} finally {
  await closeDatabase();
}
