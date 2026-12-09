import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { JIUJIE_PATH_ID, JIUJIE_SKILL_ID as SKILL, JIUJIE_STATUS_ID as STATUS, JIUJIE_V6_DEFINITION } from '@daoyou/game-content/sects/jiujie';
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
import { and, eq, inArray, notInArray, or, sql } from 'drizzle-orm';

const key = 'migration.jiujie_mobile.v2';
const legacyKey = 'migration.jiujie_mobile.v1';
const sectId = JIUJIE_V6_DEFINITION.id;
const paths: string[] = Object.values(JIUJIE_PATH_ID);
const belongsToJiujie = (id: string | undefined) => id?.startsWith('jiujie.') ?? false;
const oldSkill = (name: string) => 'jiujie.skill.' + name;
const skillMap = new Map<string, string>([
  ...Object.values(SKILL).map(id => [id, id] as const),
  ...[1, 2, 3].map(rank => [oldSkill('strike_' + rank), SKILL.ThunderSlash] as const),
  ...[2, 3].map(rank => [oldSkill('sweep_' + rank), SKILL.Sweep] as const),
  [oldSkill('edict'), SKILL.Thunderstorm],
  [oldSkill('six_thunder'), SKILL.Thunderstorm],
]);
const retiredSkills = ['jiujie.skill.calm', 'jiujie.skill.suppress'];
const retiredStatus = 'jiujie.status.suppress';

type Rule = AutoStrategy['rules'][number];
type RemovedReason = 'deleted-skill' | 'old-state' | 'old-target' | 'old-resource' | 'deleted-recovery' | 'wrong-path' | 'duplicate';
type MigrationCounts = {
  removed: Record<RemovedReason, number>;
  remapped: number;
  clearedSlots: number;
  resetActiveSlots: number;
};

function migrateRule(rule: Rule, pathId: string, counts: MigrationCounts, legacy: boolean): Rule | undefined {
  const drop = (reason: RemovedReason) => { counts.removed[reason]++; return undefined; };
  const original = rule.action.type === 'skill' ? rule.action.skillId : undefined;
  if (original && retiredSkills.includes(original)) return drop('deleted-skill');
  for (const condition of rule.conditions) {
    if (condition.type === 'allyHpBelow' && condition.recoverySkillId && retiredSkills.includes(condition.recoverySkillId))
      return drop('deleted-recovery');
    if ((condition.type === 'selfStatus' || condition.type === 'targetStatus' || condition.type === 'allyStatus') &&
        (condition.kind === retiredStatus || condition.statusId === retiredStatus)) return drop('old-state');
  }
  if (!legacy) return rule;
  const jiujie = original !== undefined && belongsToJiujie(original);
  const skill = jiujie ? skillMap.get(original) : original;
  if (jiujie && !skill) return drop('deleted-skill');
  if (jiujie && skill) {
    if (!paths.includes(pathId)) return drop('wrong-path');
    if (original === SKILL.ThunderSlash && rule.conditions.some(condition => condition.type === 'enemyCountAtLeast'))
      return drop('old-target');
    const ally = skill === SKILL.DivineGuardian;
    if (ally && rule.target === 'lowestHpEnemy') return drop('old-target');
    if (!ally && (rule.target === 'lowestHpAlly' || (rule.targetScope && rule.targetScope !== 'any'))) return drop('old-target');
    if (skill === SKILL.DivineGuardian && rule.targetScope && rule.targetScope !== 'self' && rule.targetScope !== 'any')
      return drop('old-target');
  }
  const next = structuredClone(rule);
  for (const condition of next.conditions) {
    if (condition.type === 'allyHpBelow' && belongsToJiujie(condition.recoverySkillId)) return drop('deleted-recovery');
    if (condition.type === 'selfResourceAtLeast' && belongsToJiujie(condition.resourceId)) return drop('old-resource');
    if (condition.type !== 'selfStatus' && condition.type !== 'targetStatus' && condition.type !== 'allyStatus') continue;
    if (!belongsToJiujie(condition.kind) && !belongsToJiujie(condition.statusId)) continue;
    if (condition.stacks || condition.remainingRounds || (condition.statusId && condition.statusId !== condition.kind))
      return drop('old-state');
    delete condition.statusId;
    if (condition.kind === STATUS.Electric && paths.includes(pathId) &&
        condition.type === 'targetStatus' && condition.ownedBySelf) continue;
    if (condition.kind === STATUS.Ward && paths.includes(pathId) && condition.type === 'selfStatus') continue;
    return drop('old-state');
  }
  if (jiujie && skill) {
    next.action = { type: 'skill', skillId: skill };
    if (skill === SKILL.DivineGuardian) { next.targetScope = 'self'; next.target = 'best'; }
    if (skill === SKILL.Tribulation) next.onlyWhenMatched = true;
  }
  if (JSON.stringify(next) !== JSON.stringify(rule)) counts.remapped++;
  return next;
}

function migrateSlot(slot: AutoStrategy | null, pathId: string, counts: MigrationCounts, legacy: boolean): AutoStrategy | null {
  if (!slot) return null;
  const rules: Rule[] = [];
  const seen = new Set<string>();
  for (const rule of slot.rules) {
    const next = migrateRule(rule, pathId, counts, legacy);
    if (!next) continue;
    if (!legacy) { rules.push(next); continue; }
    const signature = JSON.stringify([
      next.action.type, next.action.type === 'skill' ? next.action.skillId : undefined,
      next.target, next.targetScope ?? 'any', next.onlyWhenMatched ?? false,
      next.conditions.map(condition => JSON.stringify(condition)).sort(),
    ]);
    if (seen.has(signature)) { counts.removed.duplicate++; continue; }
    seen.add(signature);
    rules.push(next);
  }
  if (rules.length) return { ...slot, rules };
  counts.clearedSlots++;
  return null;
}

function migrateBook(book: AutoStrategyBook, pathId: string, counts: MigrationCounts, legacy: boolean): AutoStrategyBook {
  const slots: AutoStrategyBook['slots'] = [
    migrateSlot(book.slots[0], pathId, counts, legacy),
    migrateSlot(book.slots[1], pathId, counts, legacy),
    migrateSlot(book.slots[2], pathId, counts, legacy),
  ];
  const activeSlot = book.activeSlot !== null && slots[book.activeSlot] ? book.activeSlot : null;
  if (activeSlot !== book.activeSlot) counts.resetActiveSlots++;
  return { version: 1, slots, activeSlot };
}

async function migrate(tx: DbTransaction, dryRun: boolean) {
  const [lock] = await tx.insert(appSettings).values({ key, value: '' })
    .onConflictDoNothing().returning({ key: appSettings.key });
  if (!lock) return { alreadyApplied: true };
  const [previous] = await tx.select({ key: appSettings.key }).from(appSettings).where(eq(appSettings.key, legacyKey));
  const legacy = !previous;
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
  const liveNodeIds = JIUJIE_V6_DEFINITION.paths.flatMap(path => path.nodes.map(node => node.id));
  const clearedNodes = legacy ? (await tx.delete(sectMeridianNodes).where(and(
    inArray(sectMeridianNodes.loadoutId, loadoutIds), notInArray(sectMeridianNodes.nodeId, liveNodeIds),
  ))).rowCount : 0;
  const loadouts = await tx.update(sectMeridianLoadouts)
    .set({ revision: sql`${sectMeridianLoadouts.revision} + 1` }).where(matchingLoadouts)
    .returning({ pathId: sectMeridianLoadouts.pathId });
  const states = await tx.update(sectCombatStates)
    .set({ revision: sql`${sectCombatStates.revision} + 1`, updatedAt: now })
    .where(inArray(sectCombatStates.membershipId, memberships));

  // 策略按角色和流派保存，已离宗角色的备用方案也要处理。
  const strategies = await tx.select().from(cultivatorAutoStrategies).where(legacy
    ? or(inArray(cultivatorAutoStrategies.pathId, paths), sql`${cultivatorAutoStrategies.strategy}::text LIKE '%jiujie.%'`)
    : or(...[...retiredSkills, retiredStatus].map(id => sql`strpos(${cultivatorAutoStrategies.strategy}::text, ${JSON.stringify(id)}) > 0`)));
  const counts: MigrationCounts = {
    removed: { 'deleted-skill': 0, 'old-state': 0, 'old-target': 0, 'old-resource': 0, 'deleted-recovery': 0, 'wrong-path': 0, duplicate: 0 },
    remapped: 0,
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
    const next = migrateBook(book, row.pathId, counts, legacy);
    if (JSON.stringify(next) === JSON.stringify(legacy ? row.strategy : book)) continue;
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
  let capsChanged = 0;
  let clippedResources = 0;
  for (const { character } of characters) {
    const { id, name, realm, realm_stage, vitality, strength, spirit, endurance, speed, willpower } = character;
    // Vacant condition records initialize to the new caps on their first authoritative read.
    const condition = character.condition as CultivatorCondition;
    if (legacy && condition?.resources?.hp && condition.resources.mp) {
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
    if (characters.some(({ character }) => character.id === id)) continue;
    await bumpResourceVersions(tx, [{ resourceTopic: 'player.sect-combat', scope: { kind: 'cultivator', id },
      operation: 'invalidate', eventType: key }]);
  }

  const result = { legacy, states: states.rowCount,
    loadoutsByPath: Object.fromEntries(paths.map(pathId => [pathId, loadouts.filter(loadout => loadout.pathId === pathId).length])),
    clearedNodes,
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
