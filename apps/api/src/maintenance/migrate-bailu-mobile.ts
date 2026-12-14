import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { DAO_EQUIPMENT_ESSENCES_V1, DAO_RAGE_RESOURCE } from '@daoyou/game-content/equipment/special';
import { BAILU_PATH_ID, BAILU_SKILL_ID as SKILL, BAILU_V6_DEFINITION } from '@daoyou/game-content/sects/bailu';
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

const key = 'migration.bailu_mobile.v1';
const sectId = BAILU_V6_DEFINITION.id;
const paths = Object.values(BAILU_PATH_ID);
const skills = new Set<string>(Object.values(SKILL));
const statusIds = new Set(BAILU_V6_DEFINITION.statuses.map(status => status.id));
const statusKinds = new Set(BAILU_V6_DEFINITION.statuses.map(status => status.kind));
const oldSingleSpell = 'bailu.skill.poxie';
const rage = DAO_RAGE_RESOURCE.id;
const oldJinshengCost = 70;
const newJinshengCost = 130;
const minJinshengCost = Math.floor(newJinshengCost * Math.min(
  1, ...DAO_EQUIPMENT_ESSENCES_V1.map(essence => essence.resourceCostFactors?.[rage] ?? 1),
));
const isBailu = (id: string | undefined) => id?.startsWith('bailu.') ?? false;

type Rule = AutoStrategy['rules'][number];
type RemovedReason = 'deleted-skill' | 'old-state' | 'old-target' | 'old-resource' | 'deleted-recovery';
type MigrationCounts = {
  removed: Record<RemovedReason, number>;
  remapped: number;
  clearedSlots: number;
};

function removedRuleReason(rule: Rule, skill: string | undefined): RemovedReason | undefined {
  if (isBailu(skill) && !skills.has(skill!) && skill !== oldSingleSpell) return 'deleted-skill';
  let minRage = minJinshengCost;
  let maxRage = DAO_RAGE_RESOURCE.max;
  for (const condition of rule.conditions) {
    if (condition.type === 'allyHpBelow' && isBailu(condition.recoverySkillId)) return 'deleted-recovery';
    if (condition.type === 'selfResourceAtLeast') {
      if (isBailu(condition.resourceId)) return 'old-resource';
      if (skill === SKILL.Jinsheng && condition.resourceId === rage) {
        const comparison = condition.comparison ?? 'gte';
        const amount = condition.amount;
        if (amount === oldJinshengCost && comparison !== 'gte') return 'old-resource';
        switch (comparison) {
          case 'lt': maxRage = Math.min(maxRage, amount - 1); break;
          case 'lte': maxRage = Math.min(maxRage, amount); break;
          case 'gt': minRage = Math.max(minRage, amount + 1); break;
          case 'gte': minRage = Math.max(minRage, amount === oldJinshengCost ? newJinshengCost : amount); break;
          case 'eq':
            minRage = Math.max(minRage, amount);
            maxRage = Math.min(maxRage, amount);
            break;
        }
        if (minRage > maxRage) return 'old-resource';
      }
    }
    if (condition.type === 'selfStatus' || condition.type === 'targetStatus' || condition.type === 'allyStatus') {
      if ((isBailu(condition.kind) && !statusKinds.has(condition.kind)) ||
          (condition.statusId && isBailu(condition.statusId) && !statusIds.has(condition.statusId))) return 'old-state';
      if (skill === SKILL.Hushen && condition.type === 'targetStatus') return 'old-target';
    }
    if (skill === SKILL.Hushen && condition.type === 'targetHpBelow') return 'old-target';
  }
  if (isBailu(skill) && skill !== SKILL.Hushen &&
      (rule.target === 'lowestHpAlly' || (rule.targetScope && rule.targetScope !== 'any'))) return 'old-target';
}

function migrateRule(rule: Rule, counts: MigrationCounts): Rule | undefined {
  const skill = rule.action.type === 'skill' ? rule.action.skillId : undefined;
  const reason = removedRuleReason(rule, skill);
  if (reason) {
    counts.removed[reason]++;
    return;
  }
  const next = { ...rule };
  if (skill === oldSingleSpell) next.action = { type: 'skill', skillId: SKILL.Zhuxie };
  if (skill === SKILL.Hushen) {
    next.target = 'best';
    delete next.targetScope;
  }
  if (skill === SKILL.Jinsheng) {
    next.conditions = rule.conditions.map(condition =>
      condition.type === 'selfResourceAtLeast' && condition.resourceId === rage && condition.amount === oldJinshengCost
        ? { ...condition, amount: newJinshengCost } : condition);
  }
  if (JSON.stringify(next) !== JSON.stringify(rule)) counts.remapped++;
  return next;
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
  if (exporting || importing) throw new Error('请先完成或撤回待审白鹿转服申请');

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
    throw new Error('白鹿战术存档格式异常，请先检查预演的 invalidStrategies');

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
    strategies: strategies.length, strategiesUpdated, rules: counts, invalidStrategies, depthRows,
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
