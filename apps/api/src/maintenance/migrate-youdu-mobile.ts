import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { YOUDU_PATH_ID, YOUDU_SKILL_ID as SKILL, YOUDU_V6_DEFINITION } from '@daoyou/game-content/sects/youdu';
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

const key = 'migration.youdu_mobile.v1';
const sectId = YOUDU_V6_DEFINITION.id;
const paths = Object.values(YOUDU_PATH_ID);
const skills = new Set<string>(Object.values(SKILL));
const conditionKinds = new Set(['youdu.poison', 'youdu.soul_seal']);
const conditionIds = new Set(['youdu.status.poison', 'youdu.status.soul_seal']);
const isYoudu = (id: string | undefined) => id?.startsWith('youdu.') ?? false;

type Rule = AutoStrategy['rules'][number];
type RemovedReason = 'deleted-skill' | 'old-state' | 'old-target' | 'old-resource' | 'deleted-recovery';
type MigrationCounts = {
  removed: Record<RemovedReason, number>;
  remapped: number;
  clearedSlots: number;
};

function removedRuleReason(rule: Rule, skill: string | undefined): RemovedReason | undefined {
  if (skill && isYoudu(skill) && (!skills.has(skill) || skill === SKILL.SoulChase)) return 'deleted-skill';
  const allySkill = skill === SKILL.Insight || skill === SKILL.Stealth;
  const enemySkill = isYoudu(skill) && !allySkill;
  if (allySkill && rule.target === 'lowestHpEnemy') return 'old-target';
  if (enemySkill && (rule.target === 'lowestHpAlly' || (rule.targetScope && rule.targetScope !== 'any'))) return 'old-target';
  if (skill === SKILL.Stealth && rule.targetScope && !['any', 'self'].includes(rule.targetScope)) return 'old-target';
  for (const condition of rule.conditions) {
    if (condition.type === 'allyHpBelow' && isYoudu(condition.recoverySkillId) &&
        condition.recoverySkillId !== SKILL.Wither) return 'deleted-recovery';
    if (condition.type === 'selfResourceAtLeast' && isYoudu(condition.resourceId)) return 'old-resource';
    if (skill === SKILL.SoulSeal && !['roundNumber', 'selfHpBelow', 'targetHpBelow', 'enemyHpBelow',
      'allyHpBelow', 'selfResourceAtLeast'].includes(condition.type)) return 'old-target';
    if (condition.type !== 'selfStatus' && condition.type !== 'targetStatus' && condition.type !== 'allyStatus') continue;
    const affected = isYoudu(condition.kind) || isYoudu(condition.statusId);
    if (affected && (!conditionKinds.has(condition.kind) ||
        (condition.statusId && !conditionIds.has(condition.statusId)) ||
        condition.remainingRounds !== undefined || condition.stacks !== undefined)) return 'old-state';
    if (skill === SKILL.Stealth && condition.type === 'targetStatus') return 'old-target';
  }
}

function migrateRule(rule: Rule, counts: MigrationCounts): Rule | undefined {
  const skill = rule.action.type === 'skill' ? rule.action.skillId : undefined;
  const reason = removedRuleReason(rule, skill);
  if (reason) {
    counts.removed[reason]++;
    return;
  }
  if (skill === SKILL.Stealth && (rule.targetScope !== 'self' || rule.target !== 'best')) {
    counts.remapped++;
    return { ...rule, targetScope: 'self', target: 'best' };
  }
  return rule;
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
  const exporting = await tx.select({ id: transferExports.id }).from(transferExports)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, transferExports.cultivatorId))
    .where(and(eq(transferExports.status, 'pending'), eq(sectMemberships.sectId, sectId),
      eq(sectMemberships.status, 'active')));
  const importing = await tx.select({ id: transferImportRequests.id }).from(transferImportRequests)
    .where(and(eq(transferImportRequests.status, 'pending'),
      sql`${transferImportRequests.preview}->>'sectId' = ${sectId}`));
  const pendingTransfers = { exports: exporting.length, imports: importing.length };
  if (!dryRun && (pendingTransfers.exports || pendingTransfers.imports))
    throw new Error('请先完成或撤回待审幽都转服申请');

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
    .where(or(inArray(cultivatorAutoStrategies.pathId, paths),
      sql`${cultivatorAutoStrategies.strategy}::text LIKE '%youdu.%'`));
  const counts: MigrationCounts = {
    removed: { 'deleted-skill': 0, 'old-state': 0, 'old-target': 0, 'old-resource': 0, 'deleted-recovery': 0 },
    remapped: 0,
    clearedSlots: 0,
  };
  let strategiesUpdated = 0;
  const invalidStrategies: { cultivatorId: string; pathId: string }[] = [];
  for (const row of strategies) {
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
    throw new Error('幽都战术存档格式异常，请先检查预演的 invalidStrategies');

  const characters = await tx.select({ character: cultivators }).from(cultivators)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, cultivators.id))
    .where(and(eq(cultivators.status, 'active'), eq(sectMemberships.status, 'active'), eq(sectMemberships.sectId, sectId)))
    .orderBy(cultivators.id);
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
      if (condition.resources.hp.max !== attrs.maxHp || condition.resources.mp.max !== attrs.maxMp) {
        const next = rebaseCharacterResources(condition, {
          attrs, effectiveAttributes, maxHp: attrs.maxHp, maxMp: attrs.maxMp, recoveryPaused: true,
        }, now, { toxicityPenaltyMultiplier: 1, naturalRecoveryMultiplier: 0 });
        await tx.update(cultivators).set({ condition: next }).where(eq(cultivators.id, id));
        capsChanged += 1;
        if (condition.resources.hp.current > attrs.maxHp || condition.resources.mp.current > attrs.maxMp)
          clippedResources += 1;
      }
    }
    await bumpResourceVersions(tx, (['player.sect-combat', 'player.condition', 'player.profile'] as const)
      .map(resourceTopic => ({ resourceTopic, scope: { kind: 'cultivator', id },
        operation: 'invalidate', eventType: key })));
  }

  const result = { states: states.rowCount, loadouts: loadouts.rowCount, clearedNodes: nodes.rowCount,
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
