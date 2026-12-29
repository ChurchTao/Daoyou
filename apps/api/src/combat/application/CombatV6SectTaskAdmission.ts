import { activeAssistantSlots } from '@server/assistants/assistants.service.js';
import {
  SectV6TargetSchema,
  type SectV6Target,
} from '@daoyou/game-domain/combat/challenges';
import { type SectTaskBattleRuntime } from '@daoyou/contracts/combat/sect-tasks';
import { getRealmStageLevel as combatCharacterLevel } from '@daoyou/game-domain/progression';
import {
  createSectBattleHost,
  freezeSectNpcOpponent,
} from '@daoyou/game-rules/combat/sect/host';
import type { SectTaskOfferSnapshot } from '@daoyou/game-rules/sect-organization';
import { productionSectRuntime } from '@daoyou/game-rules/sect-organization/production';
import { type DbTransaction } from '@server/lib/drizzle/db.js';
import { cultivators, sectMemberships } from '@server/lib/drizzle/schema.js';
import { dungeonPlayer } from '@server/dungeon/combat-player.js';
import { redis } from '@server/lib/redis/index.js';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { randomInt, randomUUID } from 'node:crypto';
import {
  invalidSectTask,
  sectTaskPeriodKey,
} from '@server/sects/organization/SectTaskApplicationSupport.js';
import type {
  SectTaskEnrollmentContext,
  SectTaskExecutionContext,
} from '@server/sects/organization/task-executors/SectTaskExecutor.js';
import { hasActiveCombat } from '@server/combat/application/CombatOccupancy.js';

const key = (id: string) => `combat:v6:sect-task:${id}`;

type WeeklySectBattleTask = 'weekly_tournament' | 'weekly_bounty_battle';

function isWeeklySectBattleTask(taskId: string): taskId is WeeklySectBattleTask {
  return taskId === 'weekly_tournament' || taskId === 'weekly_bounty_battle';
}

function createWeeklySectTaskTarget(
  taskId: WeeklySectBattleTask,
  offer: SectTaskOfferSnapshot,
  snapshot: Pick<SectV6Target, 'lockedAt' | 'seed'>,
  sectId: string,
  name?: string,
): SectV6Target {
  const realm = offer.anchorRealm;
  const realmStage = offer.anchorRealmStage;
  const opponent = freezeSectNpcOpponent(
    taskId,
    combatCharacterLevel(realm, realmStage),
    { name, difficulty: offer.difficulty },
  );
  const sameSect = taskId === 'weekly_tournament';
  return SectV6TargetSchema.parse({
    schemaVersion: 2,
    kind: 'preset',
    realm,
    realmStage,
    lockedAt: snapshot.lockedAt,
    seed: snapshot.seed,
    contentVersion: 'combat-v6-sect-task-v1',
    resourcePolicy: 'persistent',
    opponent,
    name: opponent.units[0]!.name,
    challengeTitle: sameSect ? '宗门小比' : '悬赏令·讨伐',
    description: sameSect
      ? '本周安排与你切磋的同门。'
      : '悬赏令上记载的外宗修士。',
    sourceSectId: sectId,
    sourceSectName: productionSectRuntime.registry.require(sectId).definition.name,
  });
}

export function upgradeWeeklySectTaskTarget(
  taskId: string,
  offer: SectTaskOfferSnapshot,
  target: SectV6Target,
): SectV6Target {
  if (
    !isWeeklySectBattleTask(taskId) ||
    target.kind !== 'cultivator' ||
    !target.sourceSectId
  )
    return target;
  return createWeeklySectTaskTarget(
    taskId,
    offer,
    target,
    target.sourceSectId,
    target.name,
  );
}

export async function freezeSectTaskTarget(
  context: SectTaskEnrollmentContext,
  tx: DbTransaction,
) {
  const taskId = context.definition.id;
  const snapshot = {
    lockedAt: context.ports.clock.now().toISOString(),
    seed: randomInt(0, 0x7fffffff),
  };
  if (taskId === 'mine_patrol' || taskId === 'elder_trial') {
    const progress = await context.ports.cultivators.loadProgress(
      context.cultivatorId,
    );
    if (!progress) invalidSectTask('角色不存在');
    const opponent = freezeSectNpcOpponent(
      taskId,
      combatCharacterLevel(progress.realm, progress.stage),
    );
    return SectV6TargetSchema.parse({
      ...snapshot,
      schemaVersion: 2,
      kind: 'preset',
      realm: progress.realm,
      realmStage: progress.stage,
      contentVersion: 'combat-v6-sect-task-v1',
      resourcePolicy: 'persistent',
      opponent,
      name: opponent.units[0]!.name,
      challengeTitle: taskId === 'mine_patrol' ? '矿场巡视' : '长老试炼',
      description:
        taskId === 'mine_patrol' ? '盘踞矿脉的妖兽。' : '长老凝聚的试炼化身。',
    });
  }
  if (!isWeeklySectBattleTask(taskId)) invalidSectTask('未知宗门战斗任务');
  const ownSectId = context.membership.sectId;
  const targetSectIds =
    taskId === 'weekly_tournament'
      ? [ownSectId]
      : productionSectRuntime.registry
          .listDefinitions()
          .map(({ id }) => id)
          .filter((id) => id !== ownSectId);
  if (targetSectIds.length === 0) invalidSectTask('暂无可前往讨伐的外宗');
  const [candidate] = await tx
    .select({
      name: cultivators.name,
      sectId: sectMemberships.sectId,
    })
    .from(sectMemberships)
    .innerJoin(cultivators, eq(cultivators.id, sectMemberships.cultivatorId))
    .where(
      and(
        eq(sectMemberships.status, 'active'),
        eq(cultivators.status, 'active'),
        ne(cultivators.id, context.cultivatorId),
        inArray(sectMemberships.sectId, targetSectIds),
      ),
    )
    .orderBy(sql`random()`)
    .limit(1);
  return createWeeklySectTaskTarget(
    taskId,
    context.payload.offer,
    snapshot,
    candidate?.sectId ?? targetSectIds[randomInt(targetSectIds.length)]!,
    candidate?.name,
  );
}

export async function startSectTaskBattle(
  context: SectTaskExecutionContext,
  tx: DbTransaction,
) {
  if (await hasActiveCombat(context.cultivatorId))
    invalidSectTask('请先结束当前战斗与结算');
  const target = SectV6TargetSchema.safeParse(
    context.record.payload.executorData.battleTarget,
  );
  if (!target.success) invalidSectTask('旧版任务不可继续挑战，请等待维护处理');
  if (
    context.record.periodKey !==
    sectTaskPeriodKey(context.definition, context.ports)
  )
    invalidSectTask('任务已过期，不能开启新的挑战');
  const battleTarget = upgradeWeeklySectTaskTarget(
    context.definition.id,
    context.record.payload.offer,
    target.data,
  );
  const { player } = await dungeonPlayer(context.cultivatorId, tx);
  const host = createSectBattleHost(
    player,
    battleTarget.opponent,
    'persistent',
    battleTarget.seed,
    context.definition.id === 'mine_patrol' ||
      context.definition.id === 'weekly_bounty_battle'
      ? await activeAssistantSlots(tx, context.cultivatorId)
      : [],
  );
  await tx
    .update(cultivators)
    .set({ condition: player.cultivator.condition })
    .where(eq(cultivators.id, context.cultivatorId));
  const runtime: SectTaskBattleRuntime = {
    version: 'sect-task-session-v1',
    battleId: randomUUID(),
    userId: context.userId,
    cultivatorId: context.cultivatorId,
    recordId: context.record.id,
    taskId: context.record.taskId,
    startedAt: context.ports.clock.now().toISOString(),
    revision: 0,
    snapshot: host.runtimeSnapshot(),
  };
  // The task pointer is committed by the surrounding task transaction. An orphan cannot occupy a player.
  await redis.set(key(runtime.battleId), JSON.stringify(runtime));
  return { battleId: runtime.battleId, battleTarget };
}
