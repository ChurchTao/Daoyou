import { Button } from '@app/components/design-system/button';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import { GameIcon } from '@app/components/ui/GameIcon';
import { CultivatorMeditation } from '@app/components/feature/cultivator/CultivatorMeditation';

import type { ReactNode } from 'react';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { compileDaoEquipmentSpecialLoadoutV1 } from '@daoyou/game-rules/equipment/projection';
import type {
  DaoEquipmentInstanceV1,
  DaoEquipmentLoadoutV1,
  DaoEquipmentSlot,
} from '@daoyou/game-domain/equipment';
import { EQUIPMENT_SLOT_NAMES } from '@daoyou/game-domain/equipment';

type Item = InventoryView['items'][number];
const columns: DaoEquipmentSlot[][] = [
  ['head', 'weapon', 'belt'],
  ['necklace', 'armor', 'footwear'],
];
const icons = {
  head: '👑',
  weapon: '⚔️',
  belt: '🎗️',
  necklace: '📿',
  armor: '🥋',
  footwear: '👢',
};

export function EquipmentAction({
  item,
  equipped,
  level,
  pending,
  onEquip,
}: {
  item: Item;
  equipped: Item[];
  level?: number;
  pending: boolean;
  onEquip: () => void;
}) {
  const loadout: DaoEquipmentLoadoutV1 = {};
  for (const entry of equipped) {
    const equipment = entry.instanceData as DaoEquipmentInstanceV1;
    if (entry.id !== item.id) loadout[equipment.slot] = equipment;
  }
  const equipment = item.instanceData as DaoEquipmentInstanceV1;
  if (!item.equipped) loadout[equipment.slot] = equipment;
  const result =
    level === undefined
      ? undefined
      : compileDaoEquipmentSpecialLoadoutV1(loadout, level);
  const reason =
    result && !result.ok
      ? result.diagnostics.find((d) => d.severity === 'error')?.message
      : undefined;
  return (
    <>
      {reason ? (
        <p className="text-ink-secondary basis-full text-xs">{reason}</p>
      ) : null}
      <Button disabled={pending || !result || !result.ok} onClick={onEquip}>
        {item.equipped
          ? '卸下'
          : equipped.some(
                (entry) =>
                  (entry.instanceData as DaoEquipmentInstanceV1).slot ===
                  equipment.slot,
              )
            ? '替换'
            : '装备'}
      </Button>
    </>
  );
}

export function EquipmentRack({
  items,
  gender,
  pending,
  level,
  onSlot,
  onUnequip,
  renderLock,
}: {
  items: Item[];
  gender?: '男' | '女';
  pending: boolean;
  level?: number;
  onSlot: (slot: DaoEquipmentSlot) => void;
  renderLock: (item: Item) => ReactNode;
  onUnequip: (item: Item) => Promise<void>;
}) {
  const bySlot = new Map(
    items.map((item) => [
      (item.instanceData as DaoEquipmentInstanceV1).slot,
      item,
    ]),
  );
  return (
    <section
      data-guide="inventory.equipment"
      aria-label="已穿戴道装"
      className="border-ink/15 min-w-0 border-b pb-4 lg:border-r lg:border-b-0 lg:pr-6 lg:pb-0"
    >
      <div className="relative mx-auto h-64 max-w-80 lg:h-full lg:min-h-[21rem] lg:max-w-none">
        {gender ? (
          <CultivatorMeditation
            gender={gender}
            sizes="(min-width: 1024px) 320px, 192px"
            className="absolute inset-y-0 inset-x-16 h-full w-[calc(100%-8rem)] lg:inset-x-[4.5rem] lg:w-[calc(100%-9rem)]"
          />
        ) : null}
        {columns.map((slots, column) => (
          <div
            key={column}
            className={`absolute inset-y-0 z-10 flex w-16 flex-col justify-between lg:w-[4.5rem] ${column === 1 ? 'right-0' : 'left-0'}`}
          >
            {slots.map((slot) => {
              const item = bySlot.get(slot);
              return (
                <div key={slot}>
                  <ItemSlot
                    item={item}
                    headerAction={item && renderLock(item)}
                    emptyLabel={EQUIPMENT_SLOT_NAMES[slot]}
                    emptyIcon={
                      <GameIcon value={icons[slot]} className="opacity-30" />
                    }
                    disabled={pending}
                    badge={
                      item ? { text: '穿', tone: 'good' as const } : undefined
                    }
                    className="block w-full"
                    onQuickAction={!item ? () => onSlot(slot) : undefined}
                  >
                    {item
                      ? (close) => (
                          <EquipmentAction
                            item={item}
                            equipped={items}
                            level={level}
                            pending={pending}
                            onEquip={() => {
                              close();
                              void onUnequip(item);
                            }}
                          />
                        )
                      : undefined}
                  </ItemSlot>
                  <p
                    aria-hidden={!item}
                    className={`text-ink-secondary mt-1 hidden h-4 text-center text-xs leading-4 lg:block ${item ? '' : 'invisible'}`}
                  >
                    {EQUIPMENT_SLOT_NAMES[slot]}
                  </p>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
