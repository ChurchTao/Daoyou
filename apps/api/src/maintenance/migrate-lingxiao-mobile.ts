import {
  parseStoredAutoStrategyBook,
  type AutoStrategy,
  type AutoStrategyBook,
} from '@daoyou/game-domain/combat/auto';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { LINGXIAO_PATH_ID, LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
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

const key = 'migration.lingxiao_mobile.v1';
const sectId = LINGXIAO_V6_DEFINITION.id;
const paths = Object.values(LINGXIAO_PATH_ID);
const skills = new Set(LINGXIAO_V6_DEFINITION.skills.map(skill => skill.definition.id));
const statusIds = new Set(LINGXIAO_V6_DEFINITION.statuses.map(status => status.id));
const statusKinds = new Set(LINGXIAO_V6_DEFINITION.statuses.map(status => status.kind));

function newSkillId(id: string): string {
  return id === 'lingxiao.skill.zhanchen_long_drive' || id === 'lingxiao.skill.guiyi_long_drive'
    ? 'lingxiao.skill.long_drive' : id;
}

function validSkill(id: string) {
  return !id.startsWith('lingxiao.skill.') || skills.has(id);
}

function migrateRules(slot: AutoStrategy | null): AutoStrategy | null {
  if (!slot) return null;
  const rules = slot.rules.flatMap(rule => {
    const action = rule.action.type === 'skill'
      ? { ...rule.action, skillId: newSkillId(rule.action.skillId) } : rule.action;
    if (action.type === 'skill' && !validSkill(action.skillId)) return [];
    const waiting = action.type === 'skill' && action.skillId === 'lingxiao.skill.waiting';
    const selfSkill = waiting || (action.type === 'skill' && action.skillId === 'lingxiao.skill.sword_aura');
    const conditions: AutoStrategy['rules'][number]['conditions'] = [];
    for (const condition of rule.conditions) {
      // 惊雷改为自身指令后，无法沿用旧敌方目标的状态条件。
      if (selfSkill && condition.type === 'targetStatus') {
        if (waiting || condition.kind !== 'lingxiao.sword_aura' || condition.ownedBySelf ||
            (condition.statusId && !statusIds.has(condition.statusId))) return [];
        const { ownedBySelf: _ownership, ...state } = condition;
        conditions.push({ ...state, type: 'selfStatus' });
        continue;
      }
      switch (condition.type) {
        case 'selfResourceAtLeast':
          if (condition.resourceId.startsWith('lingxiao.resource.')) return [];
          break;
        case 'targetStatus':
        case 'allyStatus':
        case 'selfStatus':
          if (condition.kind.startsWith('lingxiao.') && !statusKinds.has(condition.kind)) return [];
          if (condition.statusId?.startsWith('lingxiao.') && !statusIds.has(condition.statusId)) return [];
          break;
        case 'allyHpBelow':
          if (condition.recoverySkillId) {
            const recoverySkillId = newSkillId(condition.recoverySkillId);
            if (!validSkill(recoverySkillId)) return [];
            conditions.push({ ...condition, recoverySkillId });
            continue;
          }
          break;
        case 'targetHpBelow':
          if (selfSkill) {
            conditions.push({ ...condition, type: waiting ? 'enemyHpBelow' : 'selfHpBelow' });
            continue;
          }
          break;
      }
      conditions.push(condition);
    }
    if (!selfSkill) return [{ ...rule, action, conditions }];
    const { targetScope: _removed, ...selfRule } = rule;
    return [{ ...selfRule, action, conditions, target: 'best' as const }];
  });
  return rules.length ? { ...slot, rules } : null;
}

function migrateBook(stored: AutoStrategy | AutoStrategyBook): AutoStrategyBook {
  const { slots, activeSlot } = parseStoredAutoStrategyBook(stored);
  const next: AutoStrategyBook['slots'] = [
    migrateRules(slots[0]), migrateRules(slots[1]), migrateRules(slots[2]),
  ];
  return { version: 1, slots: next, activeSlot: activeSlot !== null && next[activeSlot] ? activeSlot : null };
}

async function migrate(tx: DbTransaction) {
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
  if (exporting || importing) throw new Error('请先完成或撤回待审红尘转服申请');

  const matchingLoadouts = and(inArray(sectMeridianLoadouts.membershipId, memberships),
    inArray(sectMeridianLoadouts.pathId, paths));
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
  for (const row of strategies) {
    if (row.strategy.version === 2) continue;
    await tx.update(cultivatorAutoStrategies).set({ strategy: migrateBook(row.strategy), updatedAt: now })
      .where(and(eq(cultivatorAutoStrategies.cultivatorId, row.cultivatorId), eq(cultivatorAutoStrategies.pathId, row.pathId)));
  }

  const characters = await tx.select({ character: cultivators }).from(cultivators)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, cultivators.id))
    .where(and(eq(cultivators.status, 'active'), eq(sectMemberships.status, 'active'), eq(sectMemberships.sectId, sectId)))
    .orderBy(cultivators.id);
  let capsChanged = 0;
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
      }
    }
    await bumpResourceVersions(tx, (['player.sect-combat', 'player.condition', 'player.profile'] as const)
      .map(resourceTopic => ({ resourceTopic, scope: { kind: 'cultivator', id },
        operation: 'invalidate', eventType: key })));
  }

  const result = { states: states.rowCount, loadouts: loadouts.rowCount, clearedNodes: nodes.rowCount,
    strategies: strategies.length, characters: characters.length, capsChanged };
  await tx.update(appSettings).set({ value: JSON.stringify(result), updatedAt: now }).where(eq(appSettings.key, key));
  return result;
}

const dryRun = process.argv.includes('--dry-run');
const rollback = new Error('dry-run');
try {
  let result: Awaited<ReturnType<typeof migrate>> | undefined;
  try {
    await db.transaction(async tx => {
      result = await migrate(tx);
      if (dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  console.log(JSON.stringify({ dryRun, ...result }));
} finally {
  await closeDatabase();
}
