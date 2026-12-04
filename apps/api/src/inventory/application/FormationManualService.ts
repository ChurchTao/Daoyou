import type { InventoryActionSchema } from '@daoyou/contracts/inventory';
import { FORMATIONS } from '@daoyou/game-content/formations';
import { formationStudy } from '@daoyou/game-rules/formations';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import {
  cultivatorFormations,
  inventoryItems,
} from '@server/lib/drizzle/schema.js';
import type { PlayerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import {
  assertInventoryIdle,
  InventoryError,
  inventoryItemOf,
  saveInventoryPlan,
} from './InventoryService.js';

type StudyAction = Extract<
  z.infer<typeof InventoryActionSchema>,
  { action: 'study_formation' }
>;

export function studyFormation(
  actor: ActiveCultivatorRef,
  input: StudyAction,
  commands: PlayerCommandExecutor,
) {
  const { userId, cultivatorId } = actor;
  return commands.executeWithLock({
    userId,
    cultivatorId,
    source: 'inventory-study-formation',
    requestId: input.requestId,
    idempotency: {
      key: input.requestId,
      fingerprint: `${input.id}:${input.revision}`,
    },
    command: async (tx) => {
      await assertInventoryIdle(cultivatorId, tx);
      const [row] = await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.id, input.id),
            eq(inventoryItems.cultivatorId, cultivatorId),
          ),
        );
      if (!row || row.revision !== input.revision || row.location !== 'bag')
        throw new InventoryError('物品已变化，请刷新后重试');
      const known = await tx
        .select({ id: cultivatorFormations.formationId })
        .from(cultivatorFormations)
        .where(eq(cultivatorFormations.cultivatorId, cultivatorId));
      const item = inventoryItemOf(row);
      const plan = formationStudy(
        item,
        known.map((entry) => entry.id),
      );
      if (!plan.ok) throw new InventoryError(plan.reason);
      await tx
        .insert(cultivatorFormations)
        .values({ cultivatorId, formationId: plan.formationId });
      await saveInventoryPlan(cultivatorId, [item], plan.remaining, tx);
      return {
        result: {
          formationId: plan.formationId,
          name: FORMATIONS[plan.formationId].name,
        },
        resourceChanges: [
          {
            resourceTopic: 'inventory.bag',
            eventType: 'formation.learned',
            operation: 'invalidate',
          },
        ],
      };
    },
  });
}
