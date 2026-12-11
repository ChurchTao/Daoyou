import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { JIUJIE_PATH_ID, JIUJIE_SKILL_ID, JIUJIE_STATUS_ID, JIUJIE_V6_ID as sectId } from '@daoyou/game-content/sects/jiujie';
import { projectCharacterDisplaySnapshot, rebaseCharacterResources } from '@daoyou/game-rules/character/display';
import { closeDatabase, db, type DbTransaction } from '@server/lib/drizzle/db.js';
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

const key = 'migration.jiujie_thunder_rework.v1';
const paths: string[] = Object.values(JIUJIE_PATH_ID);
const skills = new Set<string>(Object.values(JIUJIE_SKILL_ID));
const statuses = new Set<string>(Object.values(JIUJIE_STATUS_ID));

type Rule = AutoStrategy['rules'][number];
type Removal = 'deletedSkill' | 'deletedStatus' | 'deletedResource' | 'deletedRecovery' | 'wrongPath';
type StrategyCounts = { removed: Record<Removal, number>; clearedSlots: number; resetActiveSlots: number };

function retired(id: string | undefined, current: ReadonlySet<string>) {
  return !!id?.startsWith('jiujie.') && !current.has(id);
}

function removalReason(rule: Rule, pathId: string): Removal | undefined {
  if (rule.action.type === 'skill') {
    const skill = rule.action.skillId;
    if (retired(skill, skills)) return 'deletedSkill';
    if (skills.has(skill) && (!paths.includes(pathId) ||
        (skill === JIUJIE_SKILL_ID.ThunderEdict && pathId !== JIUJIE_PATH_ID.Thunder))) return 'wrongPath';
  }
  for (const condition of rule.conditions) {
    if (condition.type === 'allyHpBelow' && retired(condition.recoverySkillId, skills))
      return 'deletedRecovery';
    if (condition.type === 'selfResourceAtLeast' && condition.resourceId.startsWith('jiujie.'))
      return 'deletedResource';
    if ((condition.type === 'selfStatus' || condition.type === 'targetStatus' || condition.type === 'allyStatus') &&
        (retired(condition.kind, statuses) || retired(condition.statusId, statuses)))
      return 'deletedStatus';
  }
}

function migrateSlot(slot: AutoStrategy | null, pathId: string, counts: StrategyCounts): AutoStrategy | null {
  if (!slot) return null;
  const rules = slot.rules.filter(rule => {
    const reason = removalReason(rule, pathId);
    if (!reason) return true;
    counts.removed[reason]++;
    return false;
  });
  if (rules.length === slot.rules.length) return slot;
  if (rules.length > 0) return { ...slot, rules };
  counts.clearedSlots++;
  return null;
}

function migrateBook(book: AutoStrategyBook, pathId: string, counts: StrategyCounts): AutoStrategyBook {
  const slots: AutoStrategyBook['slots'] = [
    migrateSlot(book.slots[0], pathId, counts),
    migrateSlot(book.slots[1], pathId, counts),
    migrateSlot(book.slots[2], pathId, counts),
  ];
  const activeSlot = book.activeSlot !== null && slots[book.activeSlot] ? book.activeSlot : null;
  if (activeSlot !== book.activeSlot) counts.resetActiveSlots++;
  return { version: 1, slots, activeSlot };
}

async function migrate(tx: DbTransaction, dryRun: boolean) {
  const [lock] = await tx.insert(appSettings).values({ key, value: '' })
    .onConflictDoNothing().returning({ key: appSettings.key });
  if (!lock) return { alreadyApplied: true };
  const now = new Date();
  const memberships = tx.select({ id: sectMemberships.id }).from(sectMemberships)
    .where(eq(sectMemberships.sectId, sectId));
  const exporting = await tx.select({ id: transferExports.id }).from(transferExports)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, transferExports.cultivatorId))
    .where(and(eq(transferExports.status, 'pending'), eq(sectMemberships.sectId, sectId),
      eq(sectMemberships.status, 'active')));
  const importing = await tx.select({ id: transferImportRequests.id }).from(transferImportRequests)
    .where(and(eq(transferImportRequests.status, 'pending'),
      sql`${transferImportRequests.preview}->>'sectId' = ${sectId}`));
  const pendingTransfers = { exports: exporting.length, imports: importing.length };
  if (!dryRun && (pendingTransfers.exports || pendingTransfers.imports))
    throw new Error('请先完成或撤回待审九劫天宫转服申请');

  const matchingLoadouts = and(inArray(sectMeridianLoadouts.membershipId, memberships),
    inArray(sectMeridianLoadouts.pathId, paths));
  const depthRows = await tx.select({ depth: sectCombatStates.meridianDepth, count: sql<number>`count(*)::int` })
    .from(sectCombatStates).where(inArray(sectCombatStates.membershipId, memberships)).groupBy(sectCombatStates.meridianDepth);
  const loadoutIds = tx.select({ id: sectMeridianLoadouts.id }).from(sectMeridianLoadouts).where(matchingLoadouts);
  const clearedNodes = await tx.delete(sectMeridianNodes)
    .where(inArray(sectMeridianNodes.loadoutId, loadoutIds));
  const loadouts = await tx.update(sectMeridianLoadouts)
    .set({ revision: sql`${sectMeridianLoadouts.revision} + 1` }).where(matchingLoadouts)
    .returning({ pathId: sectMeridianLoadouts.pathId });
  const states = await tx.update(sectCombatStates)
    .set({ revision: sql`${sectCombatStates.revision} + 1`, updatedAt: now })
    .where(inArray(sectCombatStates.membershipId, memberships));

  // 策略按角色和流派保存，已离宗角色的备用方案也要处理。
  const strategies = await tx.select().from(cultivatorAutoStrategies).where(or(
    inArray(cultivatorAutoStrategies.pathId, paths),
    sql`strpos(${cultivatorAutoStrategies.strategy}::text, 'jiujie.') > 0`,
  ));
  const counts: StrategyCounts = {
    removed: { deletedSkill: 0, deletedStatus: 0, deletedResource: 0, deletedRecovery: 0, wrongPath: 0 },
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
      invalidStrategies.push({ cultivatorId: row.cultivatorId, pathId: row.pathId });
      continue;
    }
    const next = migrateBook(book, row.pathId, counts);
    if (JSON.stringify(next) === JSON.stringify(book)) continue;
    await tx.update(cultivatorAutoStrategies).set({ strategy: next, updatedAt: now })
      .where(and(eq(cultivatorAutoStrategies.cultivatorId, row.cultivatorId), eq(cultivatorAutoStrategies.pathId, row.pathId)));
    updatedStrategyOwners.add(row.cultivatorId);
    strategiesUpdated++;
  }
  if (!dryRun && invalidStrategies.length)
    throw new Error('九劫天宫战术存档格式异常，请先检查预演的 invalidStrategies');

  const characters = await tx.select({ character: cultivators }).from(cultivators)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, cultivators.id))
    .where(and(eq(cultivators.status, 'active'), eq(sectMemberships.status, 'active'), eq(sectMemberships.sectId, sectId)))
    .orderBy(cultivators.id);
  const activeCharacterIds = new Set(characters.map(({ character }) => character.id));
  let capsChanged = 0;
  let clippedResources = 0;
  for (const { character } of characters) {
    const { id, name, realm, realm_stage, vitality, strength, spirit, endurance, speed, willpower } = character;
    // Vacant condition records initialize to the new caps on their first authoritative read.
    const condition = character.condition as CultivatorCondition;
    if (condition?.resources?.hp && condition.resources.mp) {
      const build = await readCharacterCombatBuild(id, tx);
      const { attrs, effectiveAttributes } = projectCharacterDisplaySnapshot({
        id, name, realm: realm as Parameters<typeof projectCharacterDisplaySnapshot>[0]['realm'],
        realm_stage: realm_stage as Parameters<typeof projectCharacterDisplaySnapshot>[0]['realm_stage'],
        attributes: { vitality, strength, spirit, endurance, speed, willpower }, condition,
      }, build);
      if (condition.resources.hp.max !== attrs.maxHp || condition.resources.mp.max !== attrs.maxMp) capsChanged++;
      if (condition.resources.hp.current > attrs.maxHp || condition.resources.mp.current > attrs.maxMp) clippedResources++;
      const next = rebaseCharacterResources(condition, {
        attrs, effectiveAttributes, maxHp: attrs.maxHp, maxMp: attrs.maxMp, recoveryPaused: true,
      }, now, { toxicityPenaltyMultiplier: 1, naturalRecoveryMultiplier: 0 });
      await tx.update(cultivators).set({ condition: next }).where(eq(cultivators.id, id));
    }
    await bumpResourceVersions(tx, (['player.sect-combat', 'player.condition', 'player.profile'] as const)
      .map(resourceTopic => ({ resourceTopic, scope: { kind: 'cultivator', id },
        operation: 'invalidate', eventType: key })));
  }

  for (const id of updatedStrategyOwners) {
    if (activeCharacterIds.has(id)) continue;
    await bumpResourceVersions(tx, [{ resourceTopic: 'player.sect-combat', scope: { kind: 'cultivator', id },
      operation: 'invalidate', eventType: key }]);
  }

  const result = { states: states.rowCount,
    loadoutsByPath: Object.fromEntries(paths.map(pathId => [pathId, loadouts.filter(loadout => loadout.pathId === pathId).length])),
    clearedNodes: clearedNodes.rowCount,
    strategies: strategies.length, strategiesUpdated, rules: counts, invalidStrategies, depthRows, pendingTransfers,
    characters: characters.length, capsChanged, clippedResources };
  await tx.update(appSettings).set({ value: JSON.stringify(result), updatedAt: now }).where(eq(appSettings.key, key));
  return result;
}

const dryRun = process.argv.includes('--dry-run');
const rollback = new Error('dry-run');
try {
  let result: Awaited<ReturnType<typeof migrate>> | undefined;
  try {
    await db.transaction(async tx => {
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
