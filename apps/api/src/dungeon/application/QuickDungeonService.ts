import { collectGrowth } from '@server/growth/collection.js';
import type { RealmType } from '@daoyou/constants/realms';
import type {
  QuickDungeonQuery,
  QuickDungeonRequest,
  QuickDungeonResult,
  QuickDungeonStatus,
} from '@daoyou/contracts/dungeon';
import { getAllSatelliteNodes } from '@daoyou/game-content/world/map';
import type { CultivationProgress } from '@daoyou/game-domain/character';
import { QUICK_TRAVEL_TALISMAN_SCENARIO } from '@daoyou/game-domain/consumables';
import { planExorcismGradeReward } from '@daoyou/game-rules/dungeon/exorcism';
import {
  canChallengeDungeonRealm,
  resolveDungeonMapConfig,
} from '@daoyou/game-rules/world/dungeon';
import { Inject, Injectable } from '@nestjs/common';
import { QiService } from '@server/cultivator/application/QiService.js';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import {
  consumeBagConsumable,
  findBagTalisman,
} from '@server/inventory/application/BagConsumables.js';
import { grantInventory } from '@server/inventory/operations.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type {
  DbClient,
  DbExecutor,
  DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  cultivators,
  dungeonQuickUnlocks,
  dungeonRuns,
} from '@server/lib/drizzle/schema.js';
import { createDomainEvent } from '@server/lib/mq/domainEventWriter.js';
import { publishTransactionalMessageBestEffort } from '@server/lib/mq/transactionalMessagePublisher.js';
import { PlayerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { ResourceEngine } from '@server/player/application/state/ResourceEngine.js';
import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  DungeonStartError,
  executeDungeonPersistenceCommand,
} from './DungeonApplicationService.js';
import { toDungeonPersistenceSettlement } from './flow/DungeonFlowService.js';
import { RewardFactory } from './flow/reward/index.js';
import { resolveDungeonReward, resolvePlanItems } from './flow/rewards.js';

function status(
  eligible: boolean,
  qi: number,
  talismans: number,
  unitQi: number,
): QuickDungeonStatus {
  return {
    eligible,
    qi,
    talismans,
    unitQi,
    maxCount: eligible ? Math.min(talismans, Math.floor(qi / unitQi)) : 0,
  };
}

async function readContext(
  actor: ActiveCultivatorRef,
  { mapNodeId, mode }: QuickDungeonQuery,
  db: DbExecutor,
) {
  const map = getAllSatelliteNodes().find((node) => node.id === mapNodeId);
  const scenario = map?.dungeon_config?.scenario;
  if (!map || !scenario || (mode === 'exorcism' && !scenario.scene))
    throw new DungeonStartError('此地无法进行该项云游', 400);
  const [player] = await db
    .select({
      realm: cultivators.realm,
      stage: cultivators.realm_stage,
      stones: cultivators.spirit_stones,
      progress: cultivators.cultivation_progress,
      qi: cultivators.qi,
      qiLastRefreshedAt: cultivators.qiLastRefreshedAt,
    })
    .from(cultivators)
    .where(
      and(
        eq(cultivators.id, actor.cultivatorId),
        eq(cultivators.userId, actor.userId),
        eq(cultivators.status, 'active'),
      ),
    );
  if (!player) throw new DungeonStartError('角色不存在', 404);
  const [unlock] = await db
    .select()
    .from(dungeonQuickUnlocks)
    .where(
      and(
        eq(dungeonQuickUnlocks.cultivatorId, actor.cultivatorId),
        eq(dungeonQuickUnlocks.mapNodeId, mapNodeId),
        eq(dungeonQuickUnlocks.mode, mode),
      ),
    );
  const stacks = await findBagTalisman(
    actor.cultivatorId,
    QUICK_TRAVEL_TALISMAN_SCENARIO,
    db,
  );
  const action =
    mode === 'exorcism'
      ? ('exorcism_start' as const)
      : ('dungeon_start' as const);
  const qi = QiService.calculateNaturalQiState(player).qi;
  const available = status(
    Boolean(unlock),
    qi,
    stacks.reduce((sum, stack) => sum + stack.quantity, 0),
    QiService.getCost(action),
  );
  return { map, player, unlock, stacks, action, available };
}

async function rollRewards(
  { map, player, unlock }: Awaited<ReturnType<typeof readContext>>,
  count: number,
  tx: DbTransaction,
) {
  const items: QuickDungeonResult['items'] = [];
  const gains: QuickDungeonResult['gains'] = [];
  function add(
    type: QuickDungeonResult['gains'][number]['type'],
    value: number,
  ) {
    const existing = gains.find((gain) => gain.type === type);
    if (existing) existing.value += value;
    else if (value > 0) gains.push({ type, value });
  }
  const { difficultyTier } = resolveDungeonMapConfig(map);
  const mapRealm = map.realm_requirement;
  const playerInfo = { realm: `${player.realm} ${player.stage}` };
  const dangerScore = 10;
  for (let i = 0; i < count; i++) {
    const rewardSeed = Math.floor(Math.random() * 0x100000000);
    if (unlock.mode === 'exorcism') {
      const reward = planExorcismGradeReward(rewardSeed, 'S', {
        mapRealm,
        playerRealm: player.realm as RealmType,
        difficultyTier,
      });
      for (const plan of reward.plans)
        items.push(...(await resolvePlanItems(plan, tx)));
      add('cultivation_exp', reward.cultivationExp);
      add('spirit_stones', reward.spiritStones);
      add(
        'comprehension_insight',
        RewardFactory.rollExorcismInsight(
          mapRealm,
          reward.insight,
          dangerScore,
          difficultyTier,
        ),
      );
      continue;
    }
    // Re-roll the first S run's reward nodes, never replay its inventory or seed.
    const state = { playerInfo, mapNodeId: map.id, dangerScore, rewardSeed };
    for (const [source, total] of [
      ['exploration', unlock.clues],
      ['battle', unlock.battles],
      ['completion', 1],
    ] as const) {
      for (let index = 0; index < total; index++) {
        const key = source === 'completion' ? source : `${source}:${index}`;
        const reward = await resolveDungeonReward(state, key, source, tx);
        items.push(...reward.items);
        add('cultivation_exp', reward.experience);
        add('spirit_stones', reward.spiritStones);
      }
    }
    for (const gain of RewardFactory.generateBaseRewards(
      mapRealm,
      'S',
      dangerScore,
      playerInfo,
      difficultyTier,
    ))
      add(gain.type, gain.value);
  }
  return { items, gains };
}

@Injectable()
export class QuickDungeonService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: DbClient,
    @Inject(PlayerCommandExecutor)
    private readonly commands: PlayerCommandExecutor,
    @Inject(ResourceEngine) private readonly resources: ResourceEngine,
  ) {}

  async status(actor: ActiveCultivatorRef, query: QuickDungeonQuery) {
    return (await readContext(actor, query, this.db)).available;
  }

  async complete(actor: ActiveCultivatorRef, input: QuickDungeonRequest) {
    const { userId, cultivatorId } = actor;
    const { mapNodeId, mode, count, requestId } = input;
    const eventIds: string[] = [];
    const committed = await this.commands.executeWithLock({
      userId,
      cultivatorId,
      source: 'dungeon_quick',
      idempotency: {
        key: requestId,
        fingerprint: JSON.stringify([mapNodeId, mode, count]),
      },
      command: async (tx) => {
        eventIds.length = 0;
        const context = await readContext(actor, input, tx);
        const { available, action, map, player, stacks } = context;
        if (!available.eligible)
          throw new DungeonStartError('请先在此地以该玩法取得 S 级评价', 409);
        if (
          !canChallengeDungeonRealm(
            player.realm as RealmType,
            map.realm_requirement,
          )
        )
          throw new DungeonStartError('当前境界不足', 409);
        if (count > available.talismans)
          throw new DungeonStartError('随身流光符不足', 409);
        if (count > available.maxCount)
          throw new DungeonStartError('灵气不足', 409);
        const [active] = await tx
          .select({ id: dungeonRuns.id })
          .from(dungeonRuns)
          .where(
            and(
              eq(dungeonRuns.cultivatorId, cultivatorId),
              isNull(dungeonRuns.endedAt),
            ),
          )
          .limit(1);
        if (active) throw new DungeonStartError('请先结束当前云游', 409);
        const actionInstanceId = randomUUID();
        const reservation = await QiService.reserveQi({
          cultivatorId,
          action,
          actionInstanceId,
          cost: count * available.unitQi,
          metadata: { mapNodeId, count, quick: true },
          tx,
        });
        let remaining = count;
        for (const stack of stacks) {
          const used = Math.min(remaining, stack.quantity);
          await consumeBagConsumable(cultivatorId, stack.id, used, tx);
          remaining -= used;
          if (!remaining) break;
        }
        const { items, gains } = await rollRewards(context, count, tx);
        const granted = await grantInventory(cultivatorId, items, tx);
        const applied = await this.resources.applyInTransaction({
          userId,
          cultivatorId,
          gain: gains,
          tx,
        });
        if (!applied.success)
          throw new DungeonStartError(
            applied.errors?.join('、') || '资源获得失败',
            409,
          );
        await QiService.commitReservation({ actionInstanceId, tx });
        await collectGrowth(tx, actor, { milestone: 'first_dungeon_completed', activity: 'dungeon_quick' });
        for (let i = 0; i < count; i++) {
          const runId = randomUUID();
          const event = await createDomainEvent(
            {
              type: 'dungeon.run.settled',
              aggregate: { type: 'dungeon-run', id: runId },
              data: { cultivatorId, runId, mapNodeId, outcome: 'completed' },
              deduplicationKey: `${cultivatorId}:dungeon:${runId}`,
            },
            tx,
          );
          eventIds.push(event.id);
        }
        const settlement = toDungeonPersistenceSettlement(applied);
        // A full insight meter or currency ceiling can reduce the actual credit.
        const before = player.progress as Partial<CultivationProgress> | null;
        const capped: QuickDungeonResult['capped'] = [];
        for (const gain of gains) {
          let credited = gain.value;
          if (
            gain.type === 'spirit_stones' &&
            settlement.currency?.spiritStones !== undefined
          ) {
            credited = settlement.currency.spiritStones - player.stones;
          } else if (
            (gain.type === 'comprehension_insight' ||
              gain.type === 'cultivation_exp') &&
            settlement.progress
          ) {
            credited =
              settlement.progress[gain.type] - (before?.[gain.type] ?? 0);
          }
          if (credited < gain.value) capped.push(gain.type);
          gain.value = Math.max(0, credited);
        }
        const result: QuickDungeonResult = {
          capped,
          sentToStorage: granted.some((item) => item.location === 'storage'),
          count,
          qiCost: reservation.consumed,
          items,
          gains,
          status: status(
            true,
            reservation.qiAfter,
            available.talismans - count,
            available.unitQi,
          ),
        };
        return executeDungeonPersistenceCommand({
          cultivatorId,
          tx,
          result,
          persist: async () => ({
            ...settlement,
            currency: {
              ...settlement.currency,
              qi: reservation.qiAfter,
              qiLastRefreshedAt: reservation.qiLastRefreshedAt,
            },
          }),
        });
      },
    });
    for (const id of eventIds)
      publishTransactionalMessageBestEffort(id, {
        source: 'dungeon_quick',
        cultivatorId,
      });
    return toPlayerStateMutationResponse(committed);
  }
}
