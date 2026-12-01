import type { AttributePlanBasis } from '@daoyou/contracts/character/attributes';
import { mutationBody } from '@app/components/feature/combat-v6/request';
import { apiFetch } from '@app/lib/api/fetch';
import { consumeResourceMutation } from '@app/lib/resources/mutations';

export async function consumeInventoryItem(
  item: { id: string; revision: number },
  quantity = 1,
  attributeBasis?: AttributePlanBasis,
) {
  return consumeResourceMutation<{ message: string }>(
    await apiFetch(
      '/api/cultivator/consume',
      mutationBody({
        consumableId: item.id,
        revision: item.revision,
        quantity,
        attributeBasis,
      }),
    ),
  );
}
