import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { WANQIAO_PATH_ID, WANQIAO_SKILL_ID as SKILL, WANQIAO_V6_DEFINITION } from '@daoyou/game-content/sects/wanqiao';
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
import { and, eq, inArray, sql } from 'drizzle-orm';

const key = 'migration.wanqiao_mobile.v1';
const sectId = WANQIAO_V6_DEFINITION.id;
const paths = Object.values(WANQIAO_PATH_ID);
const carriedSkills = new Set<string>([SKILL.Chorus, SKILL.Pierce, SKILL.Harmony]);
const isWanqiao = (id: string | undefined): id is string => id?.startsWith('wanqiao.') ?? false;

type Rule = AutoStrategy['rules'][number];
type RemovedReason = 'deleted-skill' | 'old-state' | 'old-target' | 'old-resource' | 'deleted-recovery';
type MigrationCounts = {
  removed: Record<RemovedReason, number>;
  remapped: number;
  clearedSlots: number;
};

function removedRuleReason(rule: Rule, skill: string | undefined): RemovedReason | undefined {
  if (isWanqiao(skill) && !carriedSkills.has(skill)) return 'deleted-skill';
  const harmony = skill === SKILL.Harmony;
  for (const condition of rule.conditions) {
    if (condition.type === 'allyHpBelow' && isWanqiao(condition.recoverySkillId)) return 'deleted-recovery';
    if (condition.type === 'selfResourceAtLeast' && isWanqiao(condition.resourceId)) return 'old-resource';
    if (condition.type === 'selfStatus' || condition.type === 'targetStatus' || condition.type === 'allyStatus') {
      if (isWanqiao(condition.kind) || isWanqiao(condition.statusId)) return 'old-state';
      if (harmony && condition.type === 'targetStatus') return 'old-target';
    }
    if (harmony && condition.type === 'targetHpBelow') return 'old-target';
  }
  if (isWanqiao(skill) && !harmony &&
      (rule.target === 'lowestHpAlly' || (rule.targetScope && rule.targetScope !== 'any'))) return 'old-target';
  if (harmony && rule.targetScope && rule.targetScope !== 'any' && rule.targetScope !== 'self')
    return 'old-target';
}

function migrateRule(rule: Rule, counts: MigrationCounts): Rule | undefined {
  const skill = rule.action.type === 'skill' ? rule.action.skillId : undefined;
  const reason = removedRuleReason(rule, skill);
  if (reason) {
    counts.removed[reason]++;
    return;
  }
  if (skill !== SKILL.Harmony || (rule.target === 'best' && rule.targetScope === 'self')) return rule;
  counts.remapped++;
  return { ...rule, target: 'best', targetScope: 'self' };
}

function migrateRules(slot: AutoStrategy | null, counts: MigrationCounts): AutoStrategy | null {
  if (!slot) return null;
  const rules = slot.rules.flatMap(rule => {
    const next = migrateRule(rule, counts);
    return next ? [next] : [];
  });
  if (rules.length) return { ...slot, rules };
  counts.clearedSlots++;
  return null;
}

function migrateBook(book: AutoStrategyBook, counts: MigrationCounts): AutoStrategyBook {
  const next: AutoStrategyBook['slots'] = [
    migrateRules(book.slots[0], counts), migrateRules(book.slots[1], counts), migrateRules(book.slots[2], counts),
  ];
  return { version: 1, slots: next, activeSlot: book.activeSlot !== null && next[book.activeSlot] ? book.activeSlot : null };
}

async function migrate(tx: DbTransaction, dryRun: boolean) {
  const [lock] = await tx.insert(appSettings).values({ key, value: '' })
    .onConflictDoNothing().returning({ key: appSettings.key });
  if (!lock) return { alreadyApplied: true };
  const now = new Date();
  const memberships = tx.select({ id: sectMemberships.id }).from(sectMemberships)
    .where(eq(sectMemberships.sectId, sectId));
  const [exporting] = await tx.select({ id: transferExports.id }).from(transferExports)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, transferExports.cultivatorId))
    .where(and(eq(transferExports.status, 'pending'), eq(sectMemberships.sectId, sectId),
      eq(sectMemberships.status, 'active'))).limit(1);
  const [importing] = await tx.select({ id: transferImportRequests.id }).from(transferImportRequests)
    .where(and(eq(transferImportRequests.status, 'pending'),
      sql`${transferImportRequests.preview}->>'sectId' = ${sectId}`)).limit(1);
  if (exporting || importing) throw new Error('请先完成或撤回待审万窍山转服申请');

  const matchingLoadouts = and(inArray(sectMeridianLoadouts.membershipId, memberships),
    inArray(sectMeridianLoadouts.pathId, paths));
  const depthRows = await tx.select({ depth: sectCombatStates.meridianDepth, count: sql<number>`count(*)::int` })
    .from(sectCombatStates).where(inArray(sectCombatStates.membershipId, memberships)).groupBy(sectCombatStates.meridianDepth);
  const loadoutIds = tx.select({ id: sectMeridianLoadouts.id }).from(sectMeridianLoadouts).where(matchingLoadouts);
  const nodes = await tx.delete(sectMeridianNodes).where(inArray(sectMeridianNodes.loadoutId, loadoutIds));
  const loadouts = await tx.update(sectMeridianLoadouts)
    .set({ revision: sql`${sectMeridianLoadouts.revision} + 1` }).where(matchingLoadouts);
  const states = await tx.update(sectCombatStates)
    .set({ revision: sql`${sectCombatStates.revision} + 1`, updatedAt: now })
    .where(inArray(sectCombatStates.membershipId, memberships));

  // 策略按角色和流派保存，已离宗角色的备用方案也要处理。
  const strategies = await tx.select().from(cultivatorAutoStrategies)
    .where(inArray(cultivatorAutoStrategies.pathId, paths));
  const counts: MigrationCounts = {
    removed: { 'deleted-skill': 0, 'old-state': 0, 'old-target': 0, 'old-resource': 0, 'deleted-recovery': 0 },
    remapped: 0,
    clearedSlots: 0,
  };
  let strategiesUpdated = 0;
  let formerMemberStrategies = 0;
  const invalidStrategies: { cultivatorId: string; pathId: string }[] = [];
  const activeMembers = await tx.select({ id: sectMemberships.cultivatorId }).from(sectMemberships)
    .where(and(eq(sectMemberships.sectId, sectId), eq(sectMemberships.status, 'active')));
  const activeIds = new Set(activeMembers.map(member => member.id));
  for (const row of strategies) {
    if (!activeIds.has(row.cultivatorId)) formerMemberStrategies++;
    let book: AutoStrategyBook;
    try {
      book = parseStoredAutoStrategyBook(row.strategy);
    } catch {
      invalidStrategies.push({ cultivatorId: row.cultivatorId, pathId: row.pathId });
      continue;
    }
    const next = migrateBook(book, counts);
    if (JSON.stringify(next) === JSON.stringify(row.strategy)) continue;
    await tx.update(cultivatorAutoStrategies).set({ strategy: next, updatedAt: now })
      .where(and(eq(cultivatorAutoStrategies.cultivatorId, row.cultivatorId), eq(cultivatorAutoStrategies.pathId, row.pathId)));
    strategiesUpdated++;
  }
  if (!dryRun && invalidStrategies.length)
    throw new Error('万窍山战术存档格式异常，请先检查预演的 invalidStrategies');

  const characters = await tx.select({ character: cultivators }).from(cultivators)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, cultivators.id))
    .where(and(eq(cultivators.status, 'active'), eq(sectMemberships.status, 'active'), eq(sectMemberships.sectId, sectId)))
    .orderBy(cultivators.id);
  let capsChanged = 0;
  let clippedHp = 0;
  let clippedMp = 0;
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
      if (condition.resources.hp.max !== attrs.maxHp || condition.resources.mp.max !== attrs.maxMp) {
        const next = rebaseCharacterResources(condition, {
          attrs, effectiveAttributes, maxHp: attrs.maxHp, maxMp: attrs.maxMp, recoveryPaused: true,
        }, now, { toxicityPenaltyMultiplier: 1, naturalRecoveryMultiplier: 0 });
        await tx.update(cultivators).set({ condition: next }).where(eq(cultivators.id, id));
        capsChanged += 1;
        if (condition.resources.hp.current > attrs.maxHp) clippedHp++;
        if (condition.resources.mp.current > attrs.maxMp) clippedMp++;
      }
    }
    await bumpResourceVersions(tx, (['player.sect-combat', 'player.condition', 'player.profile'] as const)
      .map(resourceTopic => ({ resourceTopic, scope: { kind: 'cultivator', id },
        operation: 'invalidate', eventType: key })));
  }

  const result = { states: states.rowCount, loadouts: loadouts.rowCount, clearedNodes: nodes.rowCount,
    strategies: strategies.length, strategiesUpdated, formerMemberStrategies,
    unchangedStrategies: strategies.length - strategiesUpdated - invalidStrategies.length, rules: counts, invalidStrategies, depthRows,
    characters: characters.length, capsChanged, clippedHp, clippedMp };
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
