import type { DaoEquipmentInstanceV1 } from '@daoyou/game-domain/equipment';
import {
  InventoryRuleError,
  type InventoryItem,
} from '@daoyou/game-domain/inventory';
import { InventoryEquipmentSchema } from './equipment.js';
import { emptySlot } from './index.js';

type InscribedEquipment = Pick<
  DaoEquipmentInstanceV1,
  'slot' | 'equipmentLevel' | 'formationInscriptions'
>;

export function canSwapEquipmentInscriptions(
  previous: InscribedEquipment,
  incoming: InscribedEquipment,
) {
  return (
    previous.slot === incoming.slot &&
    previous.equipmentLevel === incoming.equipmentLevel &&
    previous.formationInscriptions.some(Boolean) &&
    previous.formationInscriptions.some((current, index) => {
      const other = incoming.formationInscriptions[index];
      return (
        current?.patternId !== other?.patternId ||
        current?.level !== other?.level
      );
    })
  );
}

/** Plan bag/equipment locations without changing the caller's inventory. */
export function changeEquipmentLocation(
  items: InventoryItem[],
  itemId: string,
  equipped: boolean,
  previousId?: string,
  swapInscriptionsWith?: { id: string; revision: number },
): InventoryItem[] {
  const item = items.find((entry) => entry.id === itemId);
  if (!item || item.definitionId !== 'equipment.v6')
    throw new InventoryRuleError('道装不存在');
  if (item.location !== (equipped ? 'bag' : 'equipped'))
    throw new InventoryRuleError('道装位置已变化，请刷新');
  const previous =
    previousId && previousId !== itemId
      ? items.find((entry) => entry.id === previousId)
      : undefined;
  if (equipped && previousId && (!previous || previous.location !== 'equipped'))
    throw new InventoryRuleError('已穿戴道装已变化，请刷新');
  let incomingData = item.instanceData;
  let previousData = previous?.instanceData;
  if (swapInscriptionsWith) {
    if (
      !equipped ||
      !previous ||
      previous.definitionId !== 'equipment.v6' ||
      previous.id !== swapInscriptionsWith.id ||
      previous.revision !== swapInscriptionsWith.revision
    )
      throw new InventoryRuleError('已穿戴道装或阵纹已变化，请重新确认');
    const incoming = InventoryEquipmentSchema.parse(item.instanceData);
    const current = InventoryEquipmentSchema.parse(previous.instanceData);
    if (!canSwapEquipmentInscriptions(current, incoming))
      throw new InventoryRuleError('当前道装无法互换阵纹，请重新确认');
    incomingData = {
      ...incoming,
      formationInscriptions: current.formationInscriptions,
    };
    previousData = {
      ...current,
      formationInscriptions: incoming.formationInscriptions,
    };
  }
  const slot = equipped ? item.slotIndex : emptySlot(items);
  if (slot === null)
    throw new InventoryRuleError('背包已满，请先腾出一格再卸下');
  return items.map((entry) => {
    if (entry.id === itemId)
      return {
        ...entry,
        instanceData: incomingData,
        location: equipped ? 'equipped' : 'bag',
        slotIndex: equipped ? null : slot,
        revision: entry.revision + 1,
      };
    if (equipped && entry.id === previous?.id)
      return {
        ...entry,
        instanceData: previousData,
        location: 'bag',
        slotIndex: slot,
        revision: entry.revision + 1,
      };
    return entry;
  });
}
