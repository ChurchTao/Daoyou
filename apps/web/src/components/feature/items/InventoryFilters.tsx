import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Dialog } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';

import { InkDiscreteRange } from '@app/components/ui/InkDiscreteRange';
import type { InventorySort } from '@daoyou/game-domain/inventory';
import {
  INVENTORY_MATERIAL_TYPES,
  MATERIAL_TYPE_NAMES,
} from '@daoyou/game-domain/inventory';
import { ELEMENT_VALUES, type ElementType } from '@daoyou/constants/elements';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import { useState } from 'react';
import {
  defaultInventoryFilter,
  inventoryFilterActive,
  inventoryKinds,
  type InventoryFilter,
  type InventoryKind,
  type MaterialType,
} from './inventoryFilterModel';

export function InventoryFilters({
  value,
  onChange,
  kindDisabled = false,
  sort,
  onSortChange,
}: {
  value: InventoryFilter;
  onChange: (value: InventoryFilter) => void;
  kindDisabled?: boolean;
  sort?: InventorySort;
  onSortChange?: (sort: InventorySort | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<InventoryFilter>(value);
  const [draftSort, setDraftSort] = useState(sort);
  const min = draft.minRank ? QUALITY_VALUES.indexOf(draft.minRank) : 0;
  const max = draft.maxRank
    ? QUALITY_VALUES.indexOf(draft.maxRank)
    : QUALITY_VALUES.length - 1;
  function apply() {
    onChange(
      draft.kind === 'material'
        ? draft
        : { kind: kindDisabled ? value.kind : draft.kind },
    );
    onSortChange?.(draftSort);
    setOpen(false);
  }
  return (
    <>
      <Button
        onClick={() => {
          setDraft(value);
          setDraftSort(sort);
          setOpen(true);
        }}
      >
        筛选{inventoryFilterActive(value) || sort ? ' · 已启用' : ''}
      </Button>
      <Dialog.Root
        open={open}
        onOpenChange={(open) => {
          if (!open) (() => setOpen(false))();
        }}
      >
        <Dialog.Surface
          title="筛选物品"
          footer={
            <div className="flex justify-between gap-3">
              <Button
                onClick={() => {
                  setDraft(
                    kindDisabled
                      ? { kind: value.kind }
                      : defaultInventoryFilter,
                  );
                  setDraftSort(undefined);
                }}
              >
                重置
              </Button>
              <div className="flex gap-3">
                <Button onClick={() => setOpen(false)}>取消</Button>
                <Button variant="primary" onClick={apply}>
                  应用筛选
                </Button>
              </div>
            </div>
          }
        >
          <form
            className="space-y-5 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              apply();
            }}
          >
            <label className="block space-y-2">
              <span>物品类型</span>
              <SelectField
                aria-label="物品类型"
                value={draft.kind}
                disabled={kindDisabled}
                onValueChange={(nextValue) =>
                  setDraft({ kind: nextValue as InventoryKind })
                }
                className="border-ink/20 w-full border bg-transparent p-2 text-base"
              >
                {inventoryKinds.map(([kind, label]) => (
                  <SelectOption key={kind} value={kind}>
                    {label}
                  </SelectOption>
                ))}
              </SelectField>
            </label>
            {onSortChange ? (
              <label className="block space-y-2">
                <span>排序方式</span>
                <SelectField
                  aria-label="排序方式"
                  value={draftSort ?? ''}
                  onValueChange={(nextValue) =>
                    setDraftSort(
                      (nextValue || undefined) as InventorySort | undefined,
                    )
                  }
                  className="border-ink/20 w-full border bg-transparent p-2 text-base"
                >
                  <SelectOption value="">默认顺序</SelectOption>
                  <SelectOption value="updatedAt">
                    获得时间 · 最新优先
                  </SelectOption>
                  <SelectOption value="quantity">
                    堆叠数量 · 最多优先
                  </SelectOption>
                  <SelectOption value="kind">物品类型</SelectOption>
                </SelectField>
              </label>
            ) : null}
            {draft.kind === 'material' ? (
              <>
                <fieldset className="space-y-2">
                  <legend>品质范围</legend>
                  <InkDiscreteRange
                    label="品质"
                    options={QUALITY_VALUES}
                    min={min}
                    max={max}
                    onChange={(nextMin, nextMax) =>
                      setDraft((current) => ({
                        ...current,
                        minRank: nextMin ? QUALITY_VALUES[nextMin] : undefined,
                        maxRank:
                          nextMax === QUALITY_VALUES.length - 1
                            ? undefined
                            : QUALITY_VALUES[nextMax],
                      }))
                    }
                  />
                </fieldset>
                <label className="block space-y-2">
                  <span>材料类型</span>
                  <SelectField
                    aria-label="材料类型"
                    value={draft.materialType ?? ''}
                    onValueChange={(nextValue) =>
                      setDraft((current) => ({
                        ...current,
                        materialType: (nextValue || undefined) as
                          MaterialType | undefined,
                      }))
                    }
                    className="border-ink/20 w-full border bg-transparent p-2 text-base"
                  >
                    <SelectOption value="">全部材料</SelectOption>
                    {INVENTORY_MATERIAL_TYPES.map((type) => (
                      <SelectOption key={type} value={type}>
                        {MATERIAL_TYPE_NAMES[type]}
                      </SelectOption>
                    ))}
                  </SelectField>
                </label>
                <label className="block space-y-2">
                  <span>五行属性</span>
                  <SelectField
                    aria-label="五行属性"
                    value={draft.element ?? ''}
                    onValueChange={(nextValue) =>
                      setDraft((current) => ({
                        ...current,
                        element: (nextValue || undefined) as
                          ElementType | undefined,
                      }))
                    }
                    className="border-ink/20 w-full border bg-transparent p-2 text-base"
                  >
                    <SelectOption value="">全部属性</SelectOption>
                    {ELEMENT_VALUES.map((element) => (
                      <SelectOption key={element} value={element}>
                        {element}
                      </SelectOption>
                    ))}
                  </SelectField>
                </label>
              </>
            ) : null}
          </form>
        </Dialog.Surface>
      </Dialog.Root>
    </>
  );
}
