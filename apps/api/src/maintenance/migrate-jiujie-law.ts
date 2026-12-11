import { JIUJIE_PATH_ID, JIUJIE_V6_ID } from '@daoyou/game-content/sects/jiujie';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { projectCharacterDisplaySnapshot, rebaseCharacterResources } from '@daoyou/game-rules/character/display';
import { closeDatabase, db, type DbTransaction } from '@server/lib/drizzle/db.js';
import { appSettings, cultivators, sectCombatStates, sectMemberships, sectMeridianLoadouts, sectMeridianNodes,
  transferExports, transferImportRequests } from '@server/lib/drizzle/schema.js';
import { readCharacterCombatBuild } from '@server/lib/repositories/characterLoadoutRepository.js';
import { bumpResourceVersions } from '@server/lib/repositories/playerStateRepository.js';
import { and, eq, inArray, sql } from 'drizzle-orm';

const key = 'migration.jiujie_law.v1';

async function migrate(tx: DbTransaction, dryRun: boolean) {
  const [marker] = await tx.insert(appSettings).values({ key, value: '' })
    .onConflictDoNothing().returning({ key: appSettings.key });
  if (!marker) return { alreadyApplied: true };

  const pendingExports = await tx.select({ id: transferExports.id }).from(transferExports)
    .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, transferExports.cultivatorId))
    .where(and(eq(transferExports.status, 'pending'), eq(sectMemberships.status, 'active'),
      eq(sectMemberships.sectId, JIUJIE_V6_ID)));
  const pendingImports = await tx.select({ id: transferImportRequests.id }).from(transferImportRequests)
    .where(and(eq(transferImportRequests.status, 'pending'),
      sql`${transferImportRequests.preview}->>'sectId' = ${JIUJIE_V6_ID}`));
  if (!dryRun && (pendingExports.length || pendingImports.length))
    throw new Error('请先完成或撤回待审九劫天宫转服申请');

  const memberships = tx.select({ id: sectMemberships.id }).from(sectMemberships)
    .where(eq(sectMemberships.sectId, JIUJIE_V6_ID));
  const matching = and(eq(sectMeridianLoadouts.pathId, JIUJIE_PATH_ID.Law),
    inArray(sectMeridianLoadouts.membershipId, memberships));
  const loadouts = await tx.update(sectMeridianLoadouts)
    .set({ revision: sql`${sectMeridianLoadouts.revision} + 1` }).where(matching);
  const now = new Date();
  let clearedNodes = 0;
  let activeCharacters = 0;
  let rebasedResources = 0;
  if (loadouts.rowCount) {
    const loadoutIds = tx.select({ id: sectMeridianLoadouts.id }).from(sectMeridianLoadouts).where(matching);
    const membershipIds = tx.select({ id: sectMeridianLoadouts.membershipId }).from(sectMeridianLoadouts).where(matching);
    const removed = await tx.delete(sectMeridianNodes).where(inArray(sectMeridianNodes.loadoutId, loadoutIds));
    clearedNodes = removed.rowCount ?? 0;
    await tx.update(sectCombatStates).set({ revision: sql`${sectCombatStates.revision} + 1`, updatedAt: now })
      .where(inArray(sectCombatStates.membershipId, membershipIds));
    const characters = await tx.select({ character: cultivators, path: sectCombatStates.activePathId })
      .from(cultivators)
      .innerJoin(sectMemberships, eq(sectMemberships.cultivatorId, cultivators.id))
      .innerJoin(sectCombatStates, eq(sectCombatStates.membershipId, sectMemberships.id))
      .where(and(inArray(sectMemberships.id, membershipIds), eq(sectMemberships.status, 'active'), eq(cultivators.status, 'active')))
      .orderBy(cultivators.id);
    activeCharacters = characters.length;
    for (const { character, path } of characters) {
      const { id, name, realm, realm_stage, vitality, strength, spirit, endurance, speed, willpower } = character;
      const condition = character.condition as CultivatorCondition;
      if (path === JIUJIE_PATH_ID.Law && condition?.resources?.hp && condition.resources.mp) {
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
          rebasedResources++;
        }
      }
      await bumpResourceVersions(tx, (['player.sect-combat', 'player.condition', 'player.profile'] as const)
        .map(resourceTopic => ({ resourceTopic, scope: { kind: 'cultivator', id },
          operation: 'invalidate', eventType: key })));
    }
  }
  const result = { loadouts: loadouts.rowCount ?? 0, clearedNodes, activeCharacters, rebasedResources,
    pendingTransfers: { exports: pendingExports.length, imports: pendingImports.length } };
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
