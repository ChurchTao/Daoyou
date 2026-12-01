import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';
import type {
  AttributePlanActivateRequest,
  AttributePlanBasis,
  AttributePlanCreateRequest,
  AttributePlanPreviewData,
  AttributePlansData,
} from '@daoyou/contracts/character/attributes';
import {
  applyAttributePointAllocation,
  ATTRIBUTE_PLAN_SLOT_LIMIT,
  getRealmStageNaturalAttributeValue,
  readAttributePointBudget,
} from '@daoyou/game-rules/progression/attributes';
import type { DbExecutor, DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivatorAttributePlans,
  cultivators,
} from '@server/lib/drizzle/schema.js';
import { readResourceVersions } from '@server/lib/repositories/playerStateRepository.js';
import { playerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { and, asc, eq } from 'drizzle-orm';

type Actor = { userId: string; cultivatorId: string };

export class AttributePlanError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const stale = () => new AttributePlanError(409, '加点状态已变化，请刷新后重试');

export function characterAttributeColumns<T>(
  row: Record<keyof typeof attributeColumns, T>,
) {
  return {
    vitality: row.vitality,
    strength: row.strength,
    spirit: row.spirit,
    endurance: row.endurance,
    speed: row.speed,
    willpower: row.willpower,
  };
}

const attributeColumns = {
  vitality: cultivators.vitality,
  strength: cultivators.strength,
  spirit: cultivators.spirit,
  endurance: cultivators.endurance,
  speed: cultivators.speed,
  willpower: cultivators.willpower,
};

async function readProfileVersion(cultivatorId: string, q: DbExecutor) {
  const versions = await readResourceVersions(
    { kind: 'cultivator', id: cultivatorId },
    ['player.profile'],
    q,
  );
  return versions['player.profile'] ?? 0;
}

export async function assertAttributePlanBasis(
  cultivatorId: string,
  basis: AttributePlanBasis | undefined,
  q: DbExecutor,
) {
  if (!basis) {
    // Older callers can still operate while the character only has one plan.
    const [saved] = await q
      .select({ slot: cultivatorAttributePlans.slot })
      .from(cultivatorAttributePlans)
      .where(eq(cultivatorAttributePlans.cultivatorId, cultivatorId))
      .limit(1);
    if (saved) throw stale();
    return;
  }
  const profileVersion = await readProfileVersion(cultivatorId, q);
  if (
    basis.cultivatorId !== cultivatorId ||
    basis.profileVersion !== profileVersion
  )
    throw stale();
}

export async function readSavedAttributePlans(
  cultivatorId: string,
  q: DbExecutor,
) {
  const rows = await q
    .select()
    .from(cultivatorAttributePlans)
    .where(eq(cultivatorAttributePlans.cultivatorId, cultivatorId))
    .orderBy(asc(cultivatorAttributePlans.slot));
  return rows.map((row) => ({
    slot: row.slot,
    points: characterAttributeColumns(row),
  }));
}

async function readPlans(actor: Actor, q: DbExecutor) {
  const [current] = await q
    .select({
      realm: cultivators.realm,
      stage: cultivators.realm_stage,
      activeSlot: cultivators.activeAttributePlanSlot,
      unallocated: cultivators.unallocatedAttributePoints,
      ...attributeColumns,
    })
    .from(cultivators)
    .where(
      and(
        eq(cultivators.id, actor.cultivatorId),
        eq(cultivators.userId, actor.userId),
        eq(cultivators.status, 'active'),
      ),
    );
  if (!current) throw new AttributePlanError(404, '角色不存在');
  const realm = REALM_VALUES.find((value) => value === current.realm);
  const stage = REALM_STAGE_VALUES.find((value) => value === current.stage);
  if (!realm || !stage)
    throw new AttributePlanError(409, '角色境界数据异常，暂无法使用加点方案');
  const natural = getRealmStageNaturalAttributeValue(realm, stage);
  const budget = readAttributePointBudget(
    characterAttributeColumns(current),
    current.unallocated,
    natural,
  );
  if (!budget)
    throw new AttributePlanError(409, '角色属性点数据异常，暂无法使用加点方案');
  const saved = await readSavedAttributePlans(actor.cultivatorId, q);
  const { activeSlot } = current;
  if (
    activeSlot > ATTRIBUTE_PLAN_SLOT_LIMIT ||
    (activeSlot !== 1 && !saved.some((plan) => plan.slot === 1)) ||
    saved.some(
      (plan) =>
        plan.slot === activeSlot || plan.slot > ATTRIBUTE_PLAN_SLOT_LIMIT,
    )
  )
    throw new AttributePlanError(409, '加点方案栏位异常，暂无法使用');
  return { activeSlot, natural, budget, saved };
}

export async function listAttributePlans(
  actor: Actor,
  tx: DbTransaction,
): Promise<AttributePlansData> {
  const { activeSlot, budget, saved } = await readPlans(actor, tx);
  const profileVersion = await readProfileVersion(actor.cultivatorId, tx);
  return {
    basis: { cultivatorId: actor.cultivatorId, profileVersion },
    activeSlot,
    totalPoints: budget.total,
    slotLimit: ATTRIBUTE_PLAN_SLOT_LIMIT,
    plans: [...saved, { slot: activeSlot, points: budget.allocated }].sort(
      (a, b) => a.slot - b.slot,
    ),
  };
}

function resolvePlanTarget(
  state: Awaited<ReturnType<typeof readPlans>>,
  slot: number,
) {
  const saved = state.saved.find((plan) => plan.slot === slot);
  if (!saved) throw new AttributePlanError(404, '没有找到可启用的加点方案');
  const next = applyAttributePointAllocation(
    saved.points,
    state.budget.total,
    state.natural,
  );
  if (!next)
    throw new AttributePlanError(409, '该方案已超出角色当前属性点预算');
  return next;
}

export async function previewAttributePlan(
  actor: Actor,
  slot: number,
  tx: DbTransaction,
): Promise<AttributePlanPreviewData> {
  const state = await readPlans(actor, tx);
  const next = resolvePlanTarget(state, slot);
  const profileVersion = await readProfileVersion(actor.cultivatorId, tx);
  return {
    basis: { cultivatorId: actor.cultivatorId, profileVersion },
    activeSlot: state.activeSlot,
    slot,
    nextAttributes: next.attributes,
    unallocatedPoints: next.unallocated,
  };
}

export function createAttributePlan(
  actor: Actor,
  input: AttributePlanCreateRequest,
) {
  return playerCommandExecutor.executeWithLock({
    userId: actor.userId,
    cultivatorId: actor.cultivatorId,
    source: 'profile_attribute_plan_create',
    idempotency: { key: input.requestId, fingerprint: JSON.stringify(input) },
    command: async (tx) => {
      await assertAttributePlanBasis(
        actor.cultivatorId,
        input.attributeBasis,
        tx,
      );
      const { activeSlot, saved, budget, natural } = await readPlans(actor, tx);
      if (input.slot > ATTRIBUTE_PLAN_SLOT_LIMIT)
        throw new AttributePlanError(400, '该加点方案栏位尚未开放');
      if (
        input.slot === activeSlot ||
        saved.some((plan) => plan.slot === input.slot)
      )
        throw new AttributePlanError(409, '该加点方案已经建立');
      if (!applyAttributePointAllocation(input.points, budget.total, natural))
        throw new AttributePlanError(400, '已投入的点数超过角色当前属性点预算');
      await tx.insert(cultivatorAttributePlans).values({
        cultivatorId: actor.cultivatorId,
        slot: input.slot,
        ...characterAttributeColumns(input.points),
      });
      return {
        result: { slot: input.slot },
        resourceChanges: [
          {
            resourceTopic: 'player.profile',
            eventType: 'profile.attribute_plan.created',
            operation: 'invalidate',
          },
        ],
      };
    },
  });
}

export function activateAttributePlan(
  actor: Actor,
  input: AttributePlanActivateRequest,
) {
  return playerCommandExecutor.executeWithLock({
    userId: actor.userId,
    cultivatorId: actor.cultivatorId,
    source: 'profile_attribute_plan_activate',
    idempotency: { key: input.requestId, fingerprint: JSON.stringify(input) },
    command: async (tx) => {
      await assertAttributePlanBasis(
        actor.cultivatorId,
        input.attributeBasis,
        tx,
      );
      const state = await readPlans(actor, tx);
      const next = resolvePlanTarget(state, input.slot);

      await tx.insert(cultivatorAttributePlans).values({
        cultivatorId: actor.cultivatorId,
        slot: state.activeSlot,
        ...state.budget.allocated,
      });
      await tx
        .delete(cultivatorAttributePlans)
        .where(
          and(
            eq(cultivatorAttributePlans.cultivatorId, actor.cultivatorId),
            eq(cultivatorAttributePlans.slot, input.slot),
          ),
        );
      await tx
        .update(cultivators)
        .set({
          ...next.attributes,
          unallocatedAttributePoints: next.unallocated,
          activeAttributePlanSlot: input.slot,
        })
        .where(eq(cultivators.id, actor.cultivatorId));
      const patch = {
        attributes: next.attributes,
        unallocated_attribute_points: next.unallocated,
      };
      return {
        result: { ...patch, slot: input.slot },
        resourceChanges: [
          {
            resourceTopic: 'player.profile',
            eventType: 'profile.attribute_plan.activated',
            operation: 'merge',
            payload: { cultivator: patch },
          },
        ],
      };
    },
  });
}
