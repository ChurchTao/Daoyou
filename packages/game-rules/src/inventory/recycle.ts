import { isEquipmentLevel } from '@daoyou/game-domain/equipment';
import {
  ConsumableFactsSchema,
  SeedFactsSchema,
} from '@daoyou/game-domain/inventory';
import { findItemDefinition } from '@daoyou/game-content/items';
import { InventoryEquipmentSchema } from './equipment.js';
import type { InventoryItem } from '@daoyou/game-domain/inventory';

export function recycleBlockingReason(
  item: Pick<
    InventoryItem,
    'id' | 'location' | 'definitionId' | 'instanceData' | 'isLocked'
  >,
): string | null {
  if (item.isLocked) return '道装已锁定，请先解锁';
  if (item.location === 'equipped') return '请先卸下道装。';
  const definition = findItemDefinition(item.definitionId);
  if (definition?.kind === 'material') return null;
  if (
    definition?.kind === 'seed' &&
    SeedFactsSchema.safeParse(item.instanceData).success
  )
    return null;
  if (definition?.kind === 'manual_jade' && item.instanceData === null)
    return null;
  if (
    definition?.kind === 'blueprint' &&
    definition.level &&
    item.instanceData === null
  )
    return null;
  if (definition?.kind === 'equipment') {
    const parsed = InventoryEquipmentSchema.safeParse(item.instanceData);
    if (
      parsed.success &&
      parsed.data.id === item.id &&
      isEquipmentLevel(parsed.data.equipmentLevel)
    )
      return null;
  }
  if (item.definitionId === 'consumable.v1') {
    const parsed = ConsumableFactsSchema.safeParse(item.instanceData);
    if (
      parsed.success &&
      ((parsed.data.type === '丹药' && parsed.data.spec.kind === 'pill') ||
        (parsed.data.type === '灵果' &&
          parsed.data.spec.kind === 'spirit_fruit'))
    )
      return null;
  }
  return '这里只收购材料、灵种、道装、道装图纸、功法玉简、丹药与灵果，这件物品请先留好。';
}
