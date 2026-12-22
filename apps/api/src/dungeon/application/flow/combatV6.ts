import type { RealmType } from '@daoyou/constants/realms';
import type { DungeonSessionView } from '@daoyou/contracts/combat/dungeon';
import type { ResourceChange } from '@daoyou/contracts/resources';
import { EXORCISM_ENCOUNTER_PACK } from '@daoyou/game-content/dungeon/exorcism';
import { getMapNode } from '@daoyou/game-content/world/map';
import type { AssistantSelection } from '@daoyou/game-domain/assistants';
import type { CombatV6CommandGroup } from '@daoyou/game-domain/combat';
import { type DungeonBattleSnapshot } from '@daoyou/game-domain/combat/challenges';
import type { DungeonEncounterView } from '@daoyou/game-domain/dungeon';
import type { ExorcismBattleSnapshot } from '@daoyou/game-domain/dungeon/exorcism';
import { getRealmStageLevel as combatCharacterLevel } from '@daoyou/game-domain/progression';
import {
  beastVictoryExperience,
  gainBeastExp,
} from '@daoyou/game-rules/beasts/growth';
import { publicUnitAppearances } from '@daoyou/game-rules/combat/appearance';
import {
  assistantPartySize,
  withAssistants,
} from '@daoyou/game-rules/combat/assistants';
import {
  compileDungeonEncounter,
  DUNGEON_VERSIONS,
  dungeonBattleParty,
  DungeonHost,
} from '@daoyou/game-rules/combat/dungeon/host';
import { liveReplayDelta } from '@daoyou/game-rules/combat/playback';
import {
  combatV6Display,
  combatV6DisplayEvent,
  combatV6Playback,
  combatV6Units,
  visibleUnitNames,
} from '@daoyou/game-rules/combat/presentation';
import { projectCharacterToCombatV6 } from '@daoyou/game-rules/combat/projection';
import { createCombatV6Replay } from '@daoyou/game-rules/combat/replay';
import {
  applyExorcismBattle,
  compileExorcismEncounter,
  EXORCISM_VERSIONS,
  exorcismCurrentStage,
  ExorcismHost,
  planExorcismWinReward,
} from '@daoyou/game-rules/dungeon/exorcism';
import { appendDungeonReward } from '@daoyou/game-rules/rewards/dungeon';
import {
  clampDungeonEnemyRealmStage,
  resolveDungeonMapConfig,
} from '@daoyou/game-rules/world/dungeon';
import { activeAssistantSelection } from '@server/assistants/assistants.service.js';
import { autoDecision } from '@server/combat/application/auto-decision.js';
import { assembleCombatV6WildPlayer } from '@server/combat/application/CombatV6BuildService.js';
import {
  recoverPersistentBattleCondition,
  settlePersistentBattle,
} from '@server/combat/application/CombatV6PersistentCondition.js';
import { recordGrowthObserved } from '@server/cultivator/application/GrowthDomainEvents.js';
import { hasDungeonBattle } from '@server/dungeon/application/flow/occupancy.js';
import {
  resolveDungeonReward,
  resolvePlanItems,
} from '@server/dungeon/application/flow/rewards.js';
import type {
  BattleSession,
  DungeonState,
} from '@server/dungeon/application/flow/types.js';
import {
  db,
  type DbExecutor,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import { cultivatorBeasts, dungeonRuns } from '@server/lib/drizzle/schema.js';
import { redisLockKeys, withRedisLock } from '@server/lib/redis/lock.js';
import {
  beastFromRow,
  beastIndividualData,
} from '@server/lib/repositories/combatV6BeastRepository.js';
import { archiveCombatV6Replay } from '@server/lib/repositories/combatV6ReplayRepository.js';
import { lockCultivatorForStateMutation } from '@server/lib/repositories/playerStateRepository.js';
import { ResourceEventCommitter } from '@server/player/application/state/ResourceEventCommitter.js';
import { publishResourceEvents } from '@server/realtime/infrastructure/playerStateBroadcaster.js';
import { and, eq, ne } from 'drizzle-orm';
import { randomInt, randomUUID } from 'node:crypto';
import { restoreDungeonState } from './DungeonRunStore.js';

type AnyDungeonSnapshot = DungeonBattleSnapshot | ExorcismBattleSnapshot;

/** 探秘与除祟共用战斗接口，按快照版本取宿主。 */
function hostOf(
  source:
    | Pick<DungeonBattleSnapshot, 'version' | 'playerId' | 'input'>
    | Pick<ExorcismBattleSnapshot, 'version' | 'playerId' | 'input'>,
  restored?: AnyDungeonSnapshot,
): DungeonHost | ExorcismHost {
  return source.version === 'exorcism-v6-v2'
    ? new ExorcismHost(source, restored)
    : new DungeonHost(source, restored);
}

export interface DungeonBattlePayload {
  session: BattleSession;
  snapshot: AnyDungeonSnapshot;
  revision: number;
  startedAt: string;
  settled: boolean;
}
type Narration = {
  template: 'elite' | 'boss';
  enemyName: string;
  description: string;
  portrait?: string;
};
export interface DungeonEncounterPayload {
  narration?: Narration;
  encounter:
    | Pick<DungeonBattleSnapshot, 'version' | 'playerId' | 'input'>
    | Pick<ExorcismBattleSnapshot, 'version' | 'playerId' | 'input'>;
  preview: DungeonEncounterView;
}
export async function dungeonPlayer(owner: string, tx: DbExecutor = db) {
  const assembled = await assembleCombatV6WildPlayer(owner, tx);
  const projection = projectCharacterToCombatV6({
    ...assembled.player,
    side: 0,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projection.ok || !assembled.player.cultivator.condition)
    throw new Error('角色战斗数据或资源尚未初始化');
  if (!(await hasDungeonBattle(owner, tx))) {
    assembled.player.cultivator.condition =
      await recoverPersistentBattleCondition(
        owner,
        assembled.player.cultivator.condition,
        {
          maxHp: projection.unit.attrs.maxHp!,
          maxMp: projection.unit.attrs.maxMp!,
        },
        tx,
      );
  }
  return {
    ...assembled,
    projection,
    caps: {
      maxHp: projection.unit.attrs.maxHp!,
      maxMp: projection.unit.attrs.maxMp!,
    },
  };
}
function dungeonBattleSetup(state: DungeonState) {
  const map = getMapNode(state.mapNodeId);
  if (!map || !('realm_requirement' in map)) throw new Error('秘境地图无效');
  const mapConfig = resolveDungeonMapConfig(map);
  const tier = mapConfig.difficultyTier;
  const stage = state.exorcism
    ? EXORCISM_ENCOUNTER_PACK.tiers[tier].enemyStage
    : clampDungeonEnemyRealmStage(
        state.pendingAction?.costs.find((cost) => cost.type === 'battle')
          ?.metadata?.realm_stage ?? '中期',
        mapConfig,
      );
  return { realm: map.realm_requirement as RealmType, stage, tier };
}

/** Freeze just the opposing side at preview. Opening the fight refreshes the player's build. */
async function freezeDungeonEncounter(
  state: DungeonState,
  enemies: ReturnType<typeof compileDungeonEncounter>,
  seed: number,
  description: string,
  currentPlayer?: Parameters<typeof dungeonBattleParty>[0],
): Promise<DungeonEncounterPayload> {
  const player =
    currentPlayer ?? (await dungeonPlayer(state.cultivatorId)).player;
  const party = dungeonBattleParty(player);
  return {
    encounter: {
      version: state.exorcism ? 'exorcism-v6-v2' : 'dungeon-v6-v2',
      playerId: party.playerId,
      input: {
        seed,
        versions: state.exorcism ? EXORCISM_VERSIONS : DUNGEON_VERSIONS,
        units: enemies.units,
        skills: enemies.skills,
        statusDefs: enemies.statusDefs,
        enemyPlans: enemies.plans,
        enemySources: enemies.sources,
        unitAppearances: enemies.appearances,
      },
    },
    preview: {
      id: randomUUID(),
      description,
      enemies: enemies.units.map((unit) => unit.name!),
      beast:
        party.units.find(
          (unit) => unit.ownerId === party.playerId && !unit.benched,
        )?.name ?? null,
    },
  };
}

function selectionSlots(selection?: AssistantSelection) {
  return !selection || selection === 'solo' ? [] : selection.slots;
}

/** 同一场仅修士人数变化时才重编敌阵。旧预览没有席位依据，不能复用。 */
export function reuseDungeonFormation(
  previous: DungeonEncounterPayload,
  selection: AssistantSelection,
): DungeonEncounterPayload | undefined {
  const before = previous.preview.selection;
  if (
    !before ||
    assistantPartySize(selectionSlots(before)) !==
      assistantPartySize(selectionSlots(selection))
  )
    return;
  return {
    ...previous,
    preview: { ...previous.preview, id: randomUUID(), selection },
  };
}

export async function prepareDungeonEncounter(
  state: DungeonState,
  narration: Narration,
  previous?: DungeonEncounterPayload,
  requested?: AssistantSelection,
): Promise<DungeonEncounterPayload> {
  const selection =
    requested ?? (await activeAssistantSelection(db, state.cultivatorId));
  const seed = previous?.encounter.input.seed ?? randomInt(0, 0x7fffffff);
  const size = assistantPartySize(selectionSlots(selection));
  const enemies = compileDungeonEncounter(
    {
      ...dungeonBattleSetup(state),
      template: narration.template,
      enemyName: narration.enemyName,
      enemyIcon: narration.portrait
        ? `icon:portrait-${narration.portrait}`
        : undefined,
    },
    seed,
    size,
  );
  const prepared = await freezeDungeonEncounter(
    state,
    enemies,
    seed,
    narration.description,
  );
  prepared.narration = narration;
  prepared.preview.selection = selection;
  return prepared;
}

const EXORCISM_STAGE_LINES = [
  '祟气扑面，先遣的祟物已挡住去路。',
  '两侧有动静，你被埋伏了。',
  '祟主的护法现身了，它的手段和祟主如出一辙。',
  '祟主就在前方。',
];

/** 除祟的下一场：种子由本局种子和场次决定，刷新或重开不会换敌人。 */
export async function prepareExorcismEncounter(
  state: DungeonState,
  selection: AssistantSelection,
  player?: Parameters<typeof dungeonBattleParty>[0],
): Promise<DungeonEncounterPayload> {
  const run = state.exorcism;
  if (!run || state.rewardSeed === undefined) throw new Error('除祟状态缺失');
  const stage = exorcismCurrentStage(run);
  const seed = (state.rewardSeed + stage * 7919) >>> 0;
  const enemies = compileExorcismEncounter({
    ...dungeonBattleSetup(state),
    stage,
    bossId: run.bossId,
    lineageId: run.lineageId,
    partySize: assistantPartySize(selectionSlots(selection)),
  });
  const prepared = await freezeDungeonEncounter(
    state,
    enemies,
    seed,
    EXORCISM_STAGE_LINES[stage - 1],
    player,
  );
  prepared.preview.selection = selection;
  return prepared;
}

/** 以本场终局状态评定除祟评级。 */
async function settleExorcismBattle(
  state: DungeonState,
  host: ExorcismHost,
  tx: DbExecutor,
) {
  const run = state.exorcism!;
  const victory = host.trace().outcome === 'victory';
  if (victory) {
    const map = getMapNode(state.mapNodeId);
    if (!map || !('realm_requirement' in map)) throw new Error('秘境地图无效');
    const mapRealm = map.realm_requirement as RealmType;
    const planned = planExorcismWinReward(
      state.rewardSeed!,
      exorcismCurrentStage(run),
      combatCharacterLevel(mapRealm, '初期'),
      {
        mapRealm,
        playerRealm: state.playerInfo.realm.split(' ')[0] as RealmType,
        difficultyTier: resolveDungeonMapConfig(map).difficultyTier,
      },
    );
    state.v6Rewards = appendDungeonReward(state.v6Rewards ?? [], {
      key: planned.key,
      experience: planned.experience,
      spiritStones: planned.spiritStones,
      items: await resolvePlanItems(planned.plan, tx),
      beastExperience: beastVictoryExperience(host.state, host.playerId),
    });
  }
  state.exorcism = applyExorcismBattle(run, {
    victory,
    hpRatio: host.finalHpRatio(),
  });
}

export async function beginDungeonBattle(
  state: DungeonState,
  prepared: DungeonEncounterPayload,
  tx: DbTransaction,
) {
  const { player } = await dungeonPlayer(state.cultivatorId, tx);
  const input = prepared.encounter.input;
  const encounter = dungeonBattleSetup(state);
  const party = dungeonBattleParty(player);
  const restored = hostOf({
    ...prepared.encounter,
    playerId: party.playerId,
    input: withAssistants(
      {
        ...input,
        autoStrategy: party.autoStrategy,
        units: [...party.units, ...input.units],
        skills: [...party.skills, ...(input.skills ?? [])],
        statusDefs: [...party.statusDefs, ...(input.statusDefs ?? [])],
        unitAppearances: {
          ...input.unitAppearances,
          ...party.unitAppearances,
        },
      },
      selectionSlots(prepared.preview.selection),
    ),
  });
  const payload: DungeonBattlePayload = {
    session: {
      battleId: randomUUID(),
      cultivatorId: state.cultivatorId,
      dungeonStateKey: state.runId!,
      enemyData: {
        name: prepared.preview.enemies[0],
        realm: state.playerInfo.realm,
        stage: encounter.stage,
        level: String(combatCharacterLevel(encounter.realm, encounter.stage)),
        difficulty: 1,
      },
    },
    snapshot: restored.runtimeSnapshot(),
    revision: 0,
    startedAt: new Date().toISOString(),
    settled: false,
  };
  return { payload, condition: player.cultivator.condition! };
}
async function readRun(owner: string, battleId?: string, tx: DbExecutor = db) {
  const [run] = await tx
    .select()
    .from(dungeonRuns)
    .where(
      and(
        eq(dungeonRuns.cultivatorId, owner),
        ne(dungeonRuns.status, 'FINISHED'),
      ),
    )
    .limit(1);
  if (!run?.activeBattleId || (battleId && run.activeBattleId !== battleId))
    return null;
  const payload = run.battlePayload as DungeonBattlePayload;
  if (
    payload?.snapshot?.version !== 'dungeon-v6-v2' &&
    payload?.snapshot?.version !== 'exorcism-v6-v2'
  )
    throw new Error('旧秘境会话不可续跑，请由维护流程处理');
  return {
    run,
    payload,
    state: restoreDungeonState(run.runState),
  };
}
function view(payload: DungeonBattlePayload, after = -1): DungeonSessionView {
  const host = hostOf(payload.snapshot, payload.snapshot);
  const snapshot = payload.snapshot;
  return {
    apiVersion: 1,
    controlledUnitId: host.playerId,
    playback: liveReplayDelta(payload.snapshot.timeline, after),
    sessionId: payload.session.battleId,
    revision: payload.revision,
    expiresAt: new Date(Date.parse(payload.startedAt) + 86400000).toISOString(),
    combatVersions: host.state.versions,
    round: host.state.round,
    phase: host.state.phase,
    outcome: host.trace().outcome,
    units: combatV6Units(host.state, snapshot.input.statusDefs ?? []),
    display: {
      unitAppearances: publicUnitAppearances(
        snapshot.timeline.unitAppearances,
        visibleUnitNames(host.state, snapshot.events, host.playerId),
      ),
      ...combatV6Display(
        snapshot.input.skills ?? [],
        snapshot.input.statusDefs ?? [],
      ),
      unitNames: visibleUnitNames(host.state, snapshot.events, host.playerId),
    },
    commandOptions: host.finished ? undefined : host.preselectCommands(),
    controlledCommandOptions: host.finished
      ? undefined
      : host.controlledCommandOptions(),
    pendingCommand: host.state.units.find((u) => u.id === host.playerId)
      ?.command as DungeonSessionView['pendingCommand'],
    events: snapshot.events.flatMap((event, seq) =>
      seq > after ? [{ seq, event: combatV6DisplayEvent(event) }] : [],
    ),
    latestEventSeq: snapshot.events.length - 1,
  };
}
export async function getDungeonBattle(owner: string, id?: string, after = -1) {
  const found = await readRun(owner, id);
  return found ? view(found.payload, after) : null;
}
export async function changeDungeonBattle(
  actor: { userId: string; cultivatorId: string },
  id: string,
  revision: number,
  command?: { unitId: string; commands: CombatV6CommandGroup },
  autoRound?: number,
) {
  const decision = autoDecision(actor.cultivatorId, id);
  const committed = await withRedisLock(
    {
      key: redisLockKeys.cultivatorMutation(actor.cultivatorId),
      context: 'dungeon-v6-battle',
      timeoutMs: 30000,
      retries: 0,
    },
    async (lease) =>
      db.transaction(async (tx) => {
        await lockCultivatorForStateMutation(tx, actor.cultivatorId);
        const found = await readRun(actor.cultivatorId, id, tx);
        if (!found) throw new Error('遭遇战不存在');
        const { run, payload, state } = found;
        if (payload.revision !== revision)
          throw new Error('战斗状态已变化，请刷新');
        const host = hostOf(payload.snapshot, payload.snapshot);
        if (host.finished) return { battle: view(payload), changes: [] };
        if (autoRound !== undefined) {
          if (host.state.round !== autoRound)
            throw new Error('战斗回合已变化，请刷新');
          const commands = decision.choose(
            host.state,
            host.playerId,
            payload.snapshot.input.skills ?? [],
            (id) => host.currentCommands(id),
            {
              statusDefs: payload.snapshot.input.statusDefs,
              strategies: { [host.playerId]: host.playerAutoStrategy },
            },
          );
          if (commands.length) host.submitGroup(commands);
        }
        const after = payload.snapshot.events.length - 1;
        const playback = combatV6Playback(
          after,
          payload.snapshot.input.statusDefs ?? [],
          host.state,
        );
        if (command) {
          if (command.unitId !== host.playerId)
            throw new Error('无权提交此人物指令');
          host.submitGroup(command.commands);
        } else host.resolveRound(playback.capture);
        payload.snapshot = host.runtimeSnapshot();
        payload.revision++;
        if (!command)
          playback.capture(host.state, payload.snapshot.events.length - 1);
        let changes: ResourceChange[] = [];
        if (host.finished && !payload.settled) {
          await settlePersistentBattle(
            tx,
            actor.cultivatorId,
            host.state,
            payload.snapshot.events,
            host.playerId,
            payload.snapshot.input.units.find(
              (unit) => unit.id === host.playerId,
            )?.attrs,
          );
          if (state.exorcism) {
            if (!(host instanceof ExorcismHost))
              throw new Error('除祟战斗宿主不匹配');
            await settleExorcismBattle(state, host, tx);
          } else {
            if (host.trace().outcome === 'victory') {
              const reward = await resolveDungeonReward(
                state,
                `battle:${id}`,
                'battle',
                tx,
              );
              reward.beastExperience = beastVictoryExperience(
                host.state,
                host.playerId,
              );
              state.v6Rewards = appendDungeonReward(
                state.v6Rewards ?? [],
                reward,
              );
            }
          }
          await archiveCombatV6Replay(
            createCombatV6Replay({
              battleId: id,
              participants: [
                {
                  userId: actor.userId,
                  cultivatorId: actor.cultivatorId,
                  unitId: host.playerId,
                  side: 0,
                  slot: 0,
                },
              ],
              metadata: {
                schemaVersion: 1,
                sourceType: 'dungeon',
                battleType: 'pve',
                idempotencyKey: id,
                payload: { runId: run.id, nodeId: state.mapNodeId },
              },
              startedAt: payload.startedAt,
              finishedAt: new Date().toISOString(),
              reason:
                host.trace().outcome === 'aborted' ? 'fled' : 'battle-ended',
              trace: { ...host.trace(), seed: payload.snapshot.input.seed! },
            }),
            tx,
          );
          payload.settled = true;
          const committed = await new ResourceEventCommitter().commit(tx, {
            actor,
            source: 'dungeon-v6-terminal',
            scopeDefaults: { cultivatorId: actor.cultivatorId },
            changes: [
              {
                resourceTopic: 'player.condition',
                operation: 'invalidate',
                eventType: 'dungeon.battle.settled',
              },
            ],
          });
          changes = committed.changes;
        }
        lease.assertHeld();
        await tx
          .update(dungeonRuns)
          .set({ battlePayload: payload, runState: state })
          .where(eq(dungeonRuns.id, run.id));
        return {
          battle: {
            ...view(payload, after),
            ...(!command ? { playback: playback.playback } : {}),
          },
          changes,
        };
      }),
  );
  publishResourceEvents(committed.changes);
  await decision.accepted();
  return committed.battle;
}

export async function grantDungeonBeastExperience(
  state: DungeonState,
  tx: DbTransaction,
) {
  const { player } = await dungeonPlayer(state.cultivatorId, tx);
  const level = combatCharacterLevel(
    player.cultivator.realm,
    player.cultivator.realm_stage,
  );
  let observedLevel = 0;
  for (const reward of state.v6Rewards ?? []) {
    if (!reward.beastExperience) continue;
    const { beastId, amount } = reward.beastExperience;
    const [row] = await tx
      .select()
      .from(cultivatorBeasts)
      .where(
        and(
          eq(cultivatorBeasts.id, beastId),
          eq(cultivatorBeasts.cultivatorId, state.cultivatorId),
        ),
      );
    if (!row) continue;
    const progressed = gainBeastExp(beastFromRow(row), amount, level);
    observedLevel = Math.max(observedLevel, progressed.level);
    await tx
      .update(cultivatorBeasts)
      .set({
        individual: beastIndividualData(progressed),
      })
      .where(eq(cultivatorBeasts.id, beastId));
  }
  if (observedLevel > 0)
    await recordGrowthObserved(tx, {
      cultivatorId: state.cultivatorId,
      discipline: 'beasts',
      value: observedLevel,
    });
}
