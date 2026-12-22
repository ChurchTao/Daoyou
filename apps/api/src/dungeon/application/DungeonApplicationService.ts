import type { DungeonExpectedState } from '@daoyou/contracts/combat/dungeon';
import type {
  DungeonMysteryActRequest,
  DungeonMysteryDeduceRequest,
  DungeonMysteryGuardRequest,
  DungeonMysteryTalkRequest,
} from '@daoyou/contracts/dungeon/mystery';
import { type ResourceChangeDescriptor } from '@daoyou/contracts/resources';
import { getMapNode, isSatelliteNode } from '@daoyou/game-content/world/map';
import type { ExorcismSupplyChoice } from '@daoyou/game-domain/dungeon/exorcism';
import { dungeonReadiness } from '@daoyou/game-rules/dungeon';
import { canChallengeDungeonRealm } from '@daoyou/game-rules/world/dungeon';
import { dungeonPlayer } from '@server/dungeon/application/flow/combatV6.js';
import {
  type DungeonFlowService,
  type DungeonPersistenceSettlement,
} from '@server/dungeon/application/flow/DungeonFlowService.js';
import {
  toClientDungeonResult,
  toClientDungeonState,
} from '@server/dungeon/application/mystery/mysteryState.js';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import {
  redisLockKeys,
  type RedisLeaseContext,
  type withRedisLock,
} from '@server/lib/redis/lock.js';
import { RESOURCE_DATA_SCHEMAS } from '@server/lib/resources/schemas.js';
import type { Redis } from 'ioredis';

import type { PlayerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';

import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';

import type { AssistantSelection } from '@daoyou/game-domain/assistants';

type DungeonCommand =
  | {
      kind: 'battle-preview';
      encounterId: string;
      selection: AssistantSelection;
    }
  | {
      kind: 'start';
      mapNodeId: string;
      mode?: 'mystery' | 'exorcism';
    }
  | {
      kind: 'exorcism-supply';
      expected: DungeonExpectedState;
      choice: ExorcismSupplyChoice;
    }
  | { kind: 'exorcism-retreat'; expected: DungeonExpectedState }
  | ({ kind: 'mystery-act' } & DungeonMysteryActRequest)
  | ({ kind: 'mystery-deduce' } & DungeonMysteryDeduceRequest)
  | ({ kind: 'mystery-talk' } & DungeonMysteryTalkRequest)
  | ({ kind: 'mystery-guard' } & DungeonMysteryGuardRequest)
  | { kind: 'battle-begin'; encounterId: string }
  | {
      kind: 'recover';
      expected: DungeonExpectedState;
      action:
        | 'retry'
        | 'retry_continue'
        | 'retry_settle'
        | 'safe_retreat'
        | 'force_quit';
    }
  | { kind: 'quit'; expected: DungeonExpectedState }
  | { kind: 'battle-abandon'; battleId: string }
  | { kind: 'battle-execute'; battleId: string; requestId?: string };

export class DungeonStartError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
    readonly readiness?: ReturnType<typeof dungeonReadiness>,
  ) {
    super(message);
    this.name = 'DungeonStartError';
  }
}

type DungeonDeferredResult = Record<string, unknown> & {
  persist?: (tx: DbTransaction) => Promise<DungeonPersistenceSettlement | void>;
  afterCommit?: () => void;
};

export class DungeonApplicationService {
  constructor(
    private readonly flow: DungeonFlowService,
    private readonly commands: PlayerCommandExecutor,
    private readonly cache: Pick<Redis, 'get' | 'set'>,
    private readonly withLock: typeof withRedisLock,
  ) {}
  /** A synchronized read cannot report an old round while a command is still generating. */
  readDungeonState(cultivatorId: string, runId?: string) {
    return this.withLock(
      {
        key: redisLockKeys.cultivatorMutation(cultivatorId),
        context: 'dungeon-read',
        timeoutMs: 30000,
        retries: 0,
      },
      async () => {
        const state = await this.flow.getState(cultivatorId, runId);
        return state ? toClientDungeonState(state) : state;
      },
    );
  }

  async executeDungeonCommand(args: {
    userId: string;
    cultivatorId: string;
    command: DungeonCommand;
  }) {
    const source = dungeonCommandSource(args.command);
    const requestId =
      args.command.kind === 'battle-execute'
        ? (args.command.requestId ?? null)
        : null;
    const cacheKey =
      args.command.kind === 'battle-execute' && args.command.requestId
        ? dungeonBattleResultCacheKey({
            cultivatorId: args.cultivatorId,
            battleId: args.command.battleId,
            requestId: args.command.requestId,
          })
        : null;
    if (cacheKey) {
      const cached = await this.cache.get(cacheKey);
      if (cached) return JSON.parse(cached) as unknown;
    }
    const response = await this.withLock(
      {
        key: redisLockKeys.cultivatorMutation(args.cultivatorId),
        context: source,
        timeoutMs: 240_000,
        retries: 0,
      },
      async (lease) => {
        if (args.command.kind === 'start') {
          await assertDungeonStartReady({
            userId: args.userId,
            cultivatorId: args.cultivatorId,
            mapNodeId: args.command.mapNodeId,
          });
        }
        const prepared = await prepareDungeonCommand(
          this.flow,
          args.cultivatorId,
          args.command,
          lease,
        );
        lease.assertHeld();
        const hooks = asDeferredResult(prepared);
        const persist = hooks?.persist;
        const afterCommit = hooks?.afterCommit;
        const result = hooks ? stripDungeonHooks(hooks) : prepared;
        const committed = await this.commands.execute({
          coordination: { mode: 'redis', lease },
          userId: args.userId,
          cultivatorId: args.cultivatorId,
          source,
          requestId,
          allowEmpty: true,
          command: (tx) =>
            executeDungeonPersistenceCommand({
              cultivatorId: args.cultivatorId,
              result,
              invalidateBag: args.command.kind !== 'battle-preview',
              persist,
              tx,
            }),
        });
        afterCommit?.();
        // 持久化会补全 runId 等字段，投影必须在提交之后进行。
        return toPlayerStateMutationResponse({
          ...committed,
          result: toClientDungeonResult(committed.result),
        });
      },
    );
    if (cacheKey) {
      await this.cache.set(cacheKey, JSON.stringify(response), 'EX', 3600);
    }
    return response;
  }
}

async function assertDungeonStartReady(args: {
  userId: string;
  cultivatorId: string;
  mapNodeId: string;
}): Promise<void> {
  if (
    !isSatelliteNode(args.mapNodeId) ||
    !getMapNode(args.mapNodeId)?.dungeon_config
  ) {
    throw new DungeonStartError('只有秘境节点可以进行副本挑战', 400);
  }

  const { player, caps } = await dungeonPlayer(args.cultivatorId);
  const cultivator = player.cultivator;
  const selectedNode = getMapNode(args.mapNodeId);
  const selectedNodeRealm =
    selectedNode && 'realm_requirement' in selectedNode
      ? selectedNode.realm_requirement
      : null;
  if (
    selectedNodeRealm &&
    !canChallengeDungeonRealm(cultivator.realm, selectedNodeRealm)
  ) {
    throw new DungeonStartError(
      `当前境界${cultivator.realm}不可挑战${selectedNodeRealm}副本，请先提升大境界`,
      409,
    );
  }
  const entryState = {
    hp: {
      current: player.cultivator.condition!.resources.hp.current,
      max: caps.maxHp,
    },
    mp: {
      current: player.cultivator.condition!.resources.mp.current,
      max: caps.maxMp,
    },
  };
  const readiness = dungeonReadiness({
    realm: cultivator.realm,
    selectedNodeRealm,
    hp: entryState.hp,
    mp: entryState.mp,
    firstVisit: false,
  });
  if (readiness.shouldBlock) {
    throw new DungeonStartError(readiness.reasons.join('；'), 409, readiness);
  }
}

export async function executeDungeonPersistenceCommand<T>(args: {
  cultivatorId: string;
  result: T;
  invalidateBag?: boolean;
  persist?: (tx: DbTransaction) => Promise<DungeonPersistenceSettlement | void>;
  tx: DbTransaction;
}): Promise<{ result: T; resourceChanges: ResourceChangeDescriptor[] }> {
  const settlement = await args.persist?.(args.tx);
  const resourceChanges: ResourceChangeDescriptor[] = [];
  if (args.persist && args.invalidateBag !== false) {
    resourceChanges.push({
      resourceTopic: 'inventory.bag',
      eventType: 'inventory.dungeon.changed',
      operation: 'invalidate',
    });
  }

  if (settlement?.condition !== undefined) {
    resourceChanges.push({
      resourceTopic: 'player.condition',
      eventType: 'condition.changed',
      operation: 'replace',
      payload: RESOURCE_DATA_SCHEMAS['player.condition'].parse(
        settlement.condition,
      ),
    });
  }
  if (settlement?.currency && Object.keys(settlement.currency).length > 0) {
    resourceChanges.push({
      resourceTopic: 'player.currency',
      eventType: 'currency.changed',
      operation: 'merge',
      payload: settlement.currency,
    });
  }
  if (settlement?.progress !== undefined) {
    resourceChanges.push({
      resourceTopic: 'player.progress',
      eventType: 'progress.changed',
      operation: 'replace',
      payload: RESOURCE_DATA_SCHEMAS['player.progress'].parse(
        settlement.progress,
      ),
    });
  }
  if (settlement?.profile && Object.keys(settlement.profile).length > 0) {
    resourceChanges.push({
      resourceTopic: 'player.profile',
      eventType: 'profile.changed',
      operation: 'merge',
      payload: { cultivator: settlement.profile },
    });
  }
  for (const inventoryChange of settlement?.inventoryChanges ?? []) {
    resourceChanges.push(
      inventoryChange.operation === 'upsert'
        ? ({
            resourceTopic: `inventory.${inventoryChange.kind}`,
            eventType: 'inventory.dungeon.changed',
            operation: 'upsert-items',
            payload: { idKey: 'id', items: [inventoryChange.item] },
          } as ResourceChangeDescriptor)
        : ({
            resourceTopic: `inventory.${inventoryChange.kind}`,
            eventType: 'inventory.dungeon.changed',
            operation: 'remove-items',
            payload: { idKey: 'id', ids: [inventoryChange.id] },
          } as ResourceChangeDescriptor),
    );
  }
  return { result: args.result, resourceChanges };
}

function dungeonCommandSource(command: DungeonCommand): string {
  switch (command.kind) {
    case 'start':
      return command.mode === 'exorcism'
        ? 'dungeon_exorcism_start'
        : 'dungeon_start';
    case 'exorcism-supply':
      return 'dungeon_exorcism_supply';
    case 'exorcism-retreat':
      return 'dungeon_exorcism_retreat';
    case 'mystery-act':
      return 'dungeon_mystery_act';
    case 'mystery-deduce':
      return 'dungeon_mystery_deduce';
    case 'mystery-talk':
      return 'dungeon_mystery_talk';
    case 'mystery-guard':
      return 'dungeon_mystery_guard';
    case 'battle-preview':
      return 'dungeon_battle_preview';
    case 'battle-begin':
      return 'dungeon_battle_begin';
    case 'recover':
      return `dungeon_recover_${command.action}`;
    case 'quit':
      return 'dungeon_quit';
    case 'battle-abandon':
      return 'dungeon_battle_abandon';
    case 'battle-execute':
      return 'dungeon_battle_execute';
  }
}

async function prepareDungeonCommand(
  flow: DungeonFlowService,
  cultivatorId: string,
  command: DungeonCommand,
  lease: RedisLeaseContext,
): Promise<unknown> {
  const options = { deferPersistence: true as const, lease };
  if ('expected' in command) {
    const state = await flow.getState(cultivatorId);
    const expected = command.expected;
    if (
      !state ||
      state.runId !== expected.runId ||
      state.currentRound !== expected.round ||
      state.status !== expected.status ||
      (state.pendingAction?.actionId ?? null) !== expected.pendingActionId
    ) {
      throw new DungeonStartError('探索状态已变化，请重新读取', 409);
    }
  }
  switch (command.kind) {
    case 'start':
      return command.mode === 'exorcism'
        ? flow.startExorcism(cultivatorId, command.mapNodeId)
        : flow.startDungeon(cultivatorId, command.mapNodeId, options);
    case 'exorcism-supply':
      return flow.supplyExorcism(cultivatorId, command.choice);
    case 'exorcism-retreat':
      return flow.retreatExorcismRun(cultivatorId, options);
    case 'mystery-act':
      return flow.actMystery(cultivatorId, command, options);
    case 'mystery-deduce':
      return flow.deduceMystery(cultivatorId, command, options);
    case 'mystery-talk':
      return flow.talkMystery(cultivatorId, command, options);
    case 'mystery-guard':
      return flow.challengeMysteryGuard(cultivatorId, command, options);
    case 'battle-preview':
      return flow.previewBattle(
        cultivatorId,
        command.encounterId,
        command.selection,
      );
    case 'battle-begin':
      return flow.beginBattle(cultivatorId, command.encounterId, options);
    case 'recover':
      return flow.recoverDungeon(cultivatorId, command.action, options);
    case 'quit':
      return flow.quitDungeon(cultivatorId, options);
    case 'battle-abandon':
      throw new Error('请在战斗中使用逃跑指令');
    case 'battle-execute': {
      const result = await flow.executeBattle(
        cultivatorId,
        command.battleId,
        options,
      );
      const hooks = result as DungeonDeferredResult;
      return {
        callbackData: {
          dungeonState: result.state,

          isFinished: result.isFinished,
          settlement: result.settlement,
          realGains: result.realGains,
        },
        persist: hooks.persist,
        afterCommit: hooks.afterCommit,
      };
    }
  }
}

function asDeferredResult(value: unknown): DungeonDeferredResult | null {
  return value && typeof value === 'object'
    ? (value as DungeonDeferredResult)
    : null;
}

function stripDungeonHooks(
  value: DungeonDeferredResult,
): Record<string, unknown> {
  const result = { ...value };
  delete result.persist;
  delete result.afterCommit;
  return result;
}

function dungeonBattleResultCacheKey(args: {
  cultivatorId: string;
  battleId: string;
  requestId: string;
}): string {
  return `dungeon:battle-result:${args.cultivatorId}:${args.battleId}:${args.requestId}`;
}
