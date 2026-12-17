import { readCharacterEquipment, readCharacterManuals } from '@server/lib/repositories/characterLoadoutRepository.js';
import { db, runDbTasks, type DbExecutor } from '@server/lib/drizzle/db.js';
import {
  sectCombatStates,
  sectMeridianLoadouts,
  sectMethodProgress,
} from '@server/lib/drizzle/schema.js';
import { readBeastRoster } from '@server/lib/repositories/combatV6BeastRepository.js';
import { readBattleAutoStrategy } from '@server/lib/repositories/combatV6AutoStrategyRepository.js';
import {
  characterIdentityRow,
  findActiveSectMembership,
  findSectCombatState,
  readSectMethodLevels,
  readActiveSectCombatProgress,
  lockActiveMembership,
} from '@server/lib/repositories/sectCombatRepository.js';
import { lockCultivatorForStateMutation } from '@server/lib/repositories/playerStateRepository.js';
import { ResourceEventCommitter } from '@server/player/application/state/ResourceEventCommitter.js';
import { StoryService } from '@server/story/application/StoryService.js';
import type { SectCombatView } from '@daoyou/game-domain/sects';
import type { SectPathSelectionRequest } from '@daoyou/contracts/combat';
import { COMBAT_V6_BUILD_ERROR_CODE } from '@daoyou/contracts/combat';
import {
  createSectCombatView,
  createFreshCombatV6MethodLevels,
} from '@daoyou/game-rules/sects';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { type CombatV6SectId } from '@daoyou/game-domain/combat';
import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';
import { projectCharacterToCombatV6 } from '@daoyou/game-rules/combat/projection';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import type { RealmStage, RealmType } from '@daoyou/constants/realms';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { assertCombatV6MutationAllowed } from '@server/combat/application/CombatV6MutationGuard.js';

export class CombatV6BuildError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: 400 | 404 | 409 | 422 = 409,
  ) {
    super(message);
    this.name = 'CombatV6BuildError';
  }
}

export async function getSectCombatView(
  cultivatorId: string,
  q: DbExecutor,
): Promise<SectCombatView> {
  const membership = await findActiveSectMembership(cultivatorId, q);
  if (!membership) return createSectCombatView({ status: 'uninitialized' });
  if (!(membership.sectId in COMBAT_V6_SECT_DEFINITIONS)) {
    return createSectCombatView({
      status: 'uninitialized',
      membershipId: membership.membershipId,
    });
  }
  const sectId = membership.sectId as CombatV6SectId;
  const sectState = await findSectCombatState(membership.membershipId, q);
  const methodLevels = sectState
    ? await readSectMethodLevels(membership.membershipId, q)
    : createFreshCombatV6MethodLevels(sectId);
  const base = createSectCombatView({
    status:
      sectState?.activePathId
        ? 'active'
        : sectState
          ? 'pending'
          : 'uninitialized',
    revision: sectState?.revision ?? 0,
    membershipId: membership.membershipId,
    sectId,
    activePathId: sectState?.activePathId ?? undefined,
    methodLevels,
  });
  if (!sectState?.activePathId)
    return { ...base, meridianDepth: sectState?.meridianDepth ?? 0 };
  const build = await readActiveSectCombatProgress(cultivatorId, q);
  if (!build)
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.Invalid,
      'combat-v6构筑数据不完整',
      422,
    );
  return {
    ...base,
    meridianDepth: build.sect.meridianDepth,
  };
}

export async function selectInitialSectPath(
  actor: { userId: string; cultivatorId: string },
  input: SectPathSelectionRequest,
) {
  return db.transaction(async (tx) => {
    await lockCultivatorForStateMutation(tx, actor.cultivatorId);
    await assertCombatV6MutationAllowed(
      actor.cultivatorId,
      'sect_build_initialize',
    );
    const membership = await lockActiveMembership(actor.cultivatorId, tx);
    if (!membership)
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.MembershipRequired,
        '请先加入宗门',
        404,
      );
    if (!(membership.sectId in COMBAT_V6_SECT_DEFINITIONS)) {
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.SectUnsupported,
        '当前宗门尚未接入combat-v6',
        422,
      );
    }
    const sectId = membership.sectId as CombatV6SectId;
    const definition = COMBAT_V6_SECT_DEFINITIONS[sectId];
    if (!definition.paths.some((path) => path.id === input.activePathId)) {
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.PathInvalid,
        '所选流派不属于当前宗门',
        400,
      );
    }
    let sectState = await findSectCombatState(membership.membershipId, tx);
    if (
      sectState?.activePathId ||
      (sectState && sectState.revision !== input.expectedRevision)
    ) {
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.RevisionConflict,
        '构筑状态已经变化',
      );
    }
    if (!sectState) {
      [sectState] = await tx
        .insert(sectCombatStates)
        .values({ membershipId: membership.membershipId })
        .returning();
      if (!sectState)
        throw new CombatV6BuildError(
          COMBAT_V6_BUILD_ERROR_CODE.Invalid,
          '无法创建combat-v6构筑',
          422,
        );
      const fresh = createFreshCombatV6MethodLevels(sectId);
      await tx.insert(sectMethodProgress).values(
        Object.entries(fresh).map(([methodId, level]) => ({
          membershipId: membership.membershipId,
          methodId,
          level,
        })),
      );
    }
    const levels = await readSectMethodLevels(membership.membershipId, tx);
    if (
      definition.methods.some((method) => !Number.isInteger(levels[method.id]))
    ) {
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.Invalid,
        '宗门心法数据不完整',
        422,
      );
    }
    const [activated] = await tx
      .update(sectCombatStates)
      .set({
        activePathId: input.activePathId,
        revision: sql`${sectCombatStates.revision} + 1`,
      })
      .where(
        and(
          eq(sectCombatStates.membershipId, membership.membershipId),
          isNull(sectCombatStates.activePathId),
          eq(sectCombatStates.revision, input.expectedRevision),
        ),
      )
      .returning();
    if (!activated)
      throw new CombatV6BuildError(
        COMBAT_V6_BUILD_ERROR_CODE.RevisionConflict,
        '构筑状态已经变化',
      );
    await tx.insert(sectMeridianLoadouts).values(
      definition.paths.map((path) => ({
        membershipId: membership.membershipId,
        pathId: path.id,
        revision: 0,
      })),
    );
    const story = await StoryService.reconcile(actor.cultivatorId, tx);
    const state = await new ResourceEventCommitter().commit(tx, {
      actor,
      source: 'sect-combat',
      scopeDefaults: { cultivatorId: actor.cultivatorId },
      changes: [
        {
          resourceTopic: 'player.sect-combat',
          operation: 'invalidate',
          eventType: 'combat_v6.build.initialized',
        },
        ...(story?.changes ?? []),
      ],
    });
    return {
      result: await getSectCombatView(actor.cultivatorId, tx),
      state,
    };
  });
}

export async function assembleCombatV6TrainingPlayer(
  cultivatorId: string,
  q: DbExecutor,
): Promise<{
  player: CombatV6TrainingPlayerInput;
  membershipId: string;
}> {
  const membership = await findActiveSectMembership(cultivatorId, q);
  if (!membership) {
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.MembershipRequired,
      '请先加入宗门',
      404,
    );
  }
  if (!(membership.sectId in COMBAT_V6_SECT_DEFINITIONS)) {
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.SectUnsupported,
      '当前宗门尚未接入combat-v6',
      422,
    );
  }
  const [cultivator, build] = await runDbTasks(q, [
    () => characterIdentityRow(cultivatorId, q),
    () => readActiveSectCombatProgress(cultivatorId, q),
  ]);
  if (!cultivator)
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.NotInitialized,
      '找不到当前角色',
      404,
    );
  if (!build)
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.Invalid,
      'combat-v6构筑数据不完整',
      422,
    );
  const pathId = build.sect.activePathId;
  const [equipment, manuals, beasts, autoStrategy] = await runDbTasks(q, [
    () => readCharacterEquipment(cultivatorId, q),
    () => readCharacterManuals(cultivatorId, q),
    () => readBeastRoster(cultivatorId, q),
    async () => pathId ? readBattleAutoStrategy(cultivatorId, pathId, q) : undefined,
  ]);
  // Only freeze overrides for this lineup. The settings book retains inactive pets.
  if (autoStrategy?.plan) {
    const carried = new Set(beasts.lineup.carriedBeastIds);
    autoStrategy.plan.beasts.byInstance = Object.fromEntries(
      Object.entries(autoStrategy.plan.beasts.byInstance).filter(([id]) => carried.has(id)),
    );
  }
  const player: CombatV6TrainingPlayerInput = {
    ...(autoStrategy && { autoStrategy }),
    portrait: cultivator.gender === '女' ? 'icon:cultivator-female-avatar' : 'icon:cultivator-male-avatar',
    avatarId: cultivator.avatarId ?? undefined,
    cultivator: {
      id: cultivator.id,
      name: cultivator.name,
      realm: cultivator.realm as RealmType,
      realm_stage: cultivator.realm_stage as RealmStage,
      attributes: {
        vitality: cultivator.vitality,
        strength: cultivator.strength,
        spirit: cultivator.spirit,
        endurance: cultivator.endurance,
        speed: cultivator.speed,
        willpower: cultivator.willpower,
      },
      condition:
        (cultivator.condition as CultivatorCondition | null) ?? undefined,
    },
    sect: build.sect,
    equipment,
    manuals,
    beasts,
  };
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) {
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.ProjectionFailed,
      projected.diagnostics
        .map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`)
        .join('; '),
      422,
    );
  }
  return {
    player: structuredClone(player),
    membershipId: build.membershipId,
  };
}

async function assemblePersonalWildPlayer(
  cultivatorId: string,
  q: DbExecutor,
): Promise<CombatV6TrainingPlayerInput> {
  const cultivator = await characterIdentityRow(cultivatorId, q);
  if (!cultivator) {
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.NotInitialized,
      '找不到当前角色',
      404,
    );
  }
  const [equipment, manuals, beasts] = await runDbTasks(q, [
    () => readCharacterEquipment(cultivatorId, q),
    () => readCharacterManuals(cultivatorId, q),
    () => readBeastRoster(cultivatorId, q),
  ]);
  const player: CombatV6TrainingPlayerInput = {
    portrait:
      cultivator.gender === '女'
        ? 'icon:cultivator-female-avatar'
        : 'icon:cultivator-male-avatar',
    avatarId: cultivator.avatarId ?? undefined,
    cultivator: {
      id: cultivator.id,
      name: cultivator.name,
      realm: cultivator.realm as RealmType,
      realm_stage: cultivator.realm_stage as RealmStage,
      attributes: {
        vitality: cultivator.vitality,
        strength: cultivator.strength,
        spirit: cultivator.spirit,
        endurance: cultivator.endurance,
        speed: cultivator.speed,
        willpower: cultivator.willpower,
      },
      condition:
        (cultivator.condition as CultivatorCondition | null) ?? undefined,
    },
    equipment,
    manuals,
    beasts,
  };
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) {
    throw new CombatV6BuildError(
      COMBAT_V6_BUILD_ERROR_CODE.ProjectionFailed,
      projected.diagnostics
        .map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`)
        .join('; '),
      422,
    );
  }
  return structuredClone(player);
}

export async function assembleCombatV6WildPlayer(
  cultivatorId: string,
  q: DbExecutor,
): Promise<{
  player: CombatV6TrainingPlayerInput;
  membershipId: string | null;
}> {
  const membership = await findActiveSectMembership(cultivatorId, q);
  if (membership && membership.sectId in COMBAT_V6_SECT_DEFINITIONS) {
    return assembleCombatV6TrainingPlayer(cultivatorId, q);
  }
  return {
    player: await assemblePersonalWildPlayer(cultivatorId, q),
    membershipId: membership?.membershipId ?? null,
  };
}
