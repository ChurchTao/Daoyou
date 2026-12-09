import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { InventoryHeader } from '@app/components/feature/items/InventoryHeader';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useInventoryBag } from '@app/lib/resources/bag';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useCultivatorCurrency } from '@app/lib/resources/player';
import { ELEMENT_VALUES } from '@daoyou/constants/elements';
import { QUALITY_VALUES, type Quality } from '@daoyou/constants/qualities';
import {
  AuctionBuyOrderCreateSchema,
  type AuctionListingView,
} from '@daoyou/contracts/auction';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { AUCTION_MIN_QUALITY } from '@daoyou/game-content/auction/config';
import {
  AUCTION_MAX_TRANSACTION_TOTAL,
  auctionMaterialConditionLabel,
  type AuctionMaterialCondition,
} from '@daoyou/game-domain/auction';
import {
  INVENTORY_MATERIAL_TYPES,
  MATERIAL_TYPE_NAMES,
  MaterialFactsSchema,
} from '@daoyou/game-domain/inventory';
import {
  auctionBuyOrderTargetBlockReason,
  auctionItemPriceCap,
  auctionListingStackLimit,
  auctionMaterialConditionBlockReason,
  auctionSellerReceiptAllows,
  getAuctionUnitPriceCap,
  isAuctionListableQuality,
} from '@daoyou/game-rules/auction';
import { useRef, useState } from 'react';

type BagItem = InventoryView['items'][number];
type InventoryMaterialType = (typeof INVENTORY_MATERIAL_TYPES)[number];
type BuyMode = 'exact' | 'condition';

function listingPriceCap(listing: AuctionListingView) {
  if (listing.itemType === 'beast') return 0;
  return auctionItemPriceCap(listing.item);
}

function conditionDefaultQuality(rank: Quality | undefined): Quality {
  return rank && isAuctionListableQuality(rank) ? rank : AUCTION_MIN_QUALITY;
}

function materialFactsOf(
  item?: Pick<BagItem, 'definitionId' | 'instanceData'>,
) {
  if (item?.definitionId !== 'material.v1') return undefined;
  const facts = MaterialFactsSchema.safeParse(item.instanceData);
  return facts.success ? facts.data : undefined;
}

export function AuctionBuyOrderForm({
  listingSource,
  onClearSource,
  blockReason,
  onSuccess,
}: {
  listingSource?: AuctionListingView;
  onClearSource: () => void;
  blockReason: string;
  onSuccess: () => void;
}) {
  const isListingSource = Boolean(listingSource);
  const listingItem =
    listingSource && listingSource.itemType !== 'beast'
      ? listingSource.item
      : undefined;
  const listedMaterial = materialFactsOf(listingItem);
  const [mode, setMode] = useState<BuyMode>(
    listingItem?.definitionId === 'material.v1' ? 'condition' : 'exact',
  );
  const bagQuery = useInventoryBag(!isListingSource && mode === 'exact');
  const bag = bagQuery.data;
  const bagUnavailable = !bag || bagQuery.isRefreshing || !!bagQuery.error;
  const currency = useCultivatorCurrency();
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();
  const [selectedRef, setSelectedRef] = useState<BagItem>();
  const selected = selectedRef
    ? bag?.items.find(
        (item) =>
          item.id === selectedRef.id && item.revision === selectedRef.revision,
      )
    : undefined;
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState(() =>
    listingSource &&
    listingItem?.definitionId !== 'material.v1' &&
    listingSource.itemType !== 'beast'
      ? String(listingSource.price)
      : '',
  );
  const [bagOpen, setBagOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const [conditionType, setConditionType] = useState<
    InventoryMaterialType | 'any'
  >(listedMaterial?.type ?? 'any');
  const [conditionQuality, setConditionQuality] = useState<Quality>(
    conditionDefaultQuality(listedMaterial?.rank),
  );
  const [conditionElement, setConditionElement] = useState<
    AuctionMaterialCondition['element']
  >(listedMaterial ? (listedMaterial.element ?? 'none') : 'any');

  const useCondition = mode === 'condition';
  const conditionValue: AuctionMaterialCondition | null = useCondition
    ? {
        type: conditionType === 'any' ? null : conditionType,
        quality: conditionQuality,
        element: conditionElement,
      }
    : null;
  const conditionLabel = conditionValue
    ? auctionMaterialConditionLabel(conditionValue)
    : '';
  const conditionBlockReason = conditionValue
    ? auctionMaterialConditionBlockReason(conditionValue)
    : null;
  const targetDefinitionId = useCondition
    ? 'material.v1'
    : (listingItem?.definitionId ?? selected?.definitionId);
  const targetReason =
    mode === 'exact' && !listingSource && selected
      ? auctionBuyOrderTargetBlockReason(selected)
      : null;
  const priceCap = useCondition
    ? getAuctionUnitPriceCap(conditionQuality)
    : listingSource
      ? listingPriceCap(listingSource)
      : selected
        ? auctionItemPriceCap(selected)
        : 0;
  const maxQuantity = useCondition
    ? auctionListingStackLimit('material.v1')
    : targetDefinitionId
      ? auctionListingStackLimit(targetDefinitionId)
      : 1;
  const priceValue = Number(price);
  const quantityValue = Number(quantity);
  const validNumbers =
    !!targetDefinitionId &&
    !targetReason &&
    Number.isInteger(priceValue) &&
    priceValue >= 1 &&
    priceValue <= priceCap &&
    Number.isInteger(quantityValue) &&
    quantityValue >= 1 &&
    quantityValue <= maxQuantity;
  const total = validNumbers ? priceValue * quantityValue : 0;
  const affordable = currency.data
    ? total <= currency.data.spiritStones
    : false;
  const withinTotal = total <= AUCTION_MAX_TRANSACTION_TOTAL;
  const receiptAllowed = validNumbers
    ? auctionSellerReceiptAllows(priceValue, quantityValue)
    : false;
  const canSubmit =
    !blockReason &&
    (useCondition || isListingSource || !bagUnavailable) &&
    !!targetDefinitionId &&
    !targetReason &&
    !conditionBlockReason &&
    !busy &&
    validNumbers &&
    affordable &&
    withinTotal &&
    receiptAllowed;

  function choose(item: BagItem) {
    if (pending.current || bagUnavailable) return;
    const reason = auctionBuyOrderTargetBlockReason(item);
    if (reason) {
      addToast({ title: reason, type: 'warning' });
      return;
    }
    const material = materialFactsOf(item);
    if (material) {
      setConditionType(material.type);
      setConditionQuality(material.rank);
      setConditionElement(material.element ?? 'none');
      setMode('condition');
    } else {
      setSelectedRef(item);
    }
    setQuantity('1');
    setPrice('');
    setBagOpen(false);
  }

  async function submit() {
    if (pending.current || busy || !canSubmit) return;
    const source =
      mode === 'exact'
        ? listingSource
          ? { kind: 'listing' as const, listingId: listingSource.id }
          : selected
            ? {
                kind: 'bag' as const,
                itemId: selected.id,
                revision: selected.revision,
              }
            : undefined
        : undefined;
    if (mode === 'exact' && !source) return;
    const key = JSON.stringify([
      mode,
      source ?? null,
      conditionValue,
      priceValue,
      quantityValue,
    ]);
    if (attempt.current?.key !== key)
      attempt.current = { key, id: crypto.randomUUID() };
    const parsed = AuctionBuyOrderCreateSchema.safeParse({
      requestId: attempt.current.id,
      ...(source ? { source } : {}),
      targetMode: mode,
      ...(conditionValue ? { condition: conditionValue } : {}),
      price: priceValue,
      quantity: quantityValue,
    });
    if (!parsed.success) {
      addToast({ title: '请检查收购目标、数量与单价', type: 'warning' });
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const result = await mutate<{ message: string }>(
        apiFetch('/api/auction/buy-orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed.data),
        }),
      );
      addToast({ title: result.message, type: 'success' });
      onSuccess();
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '发布收购失败',
        type: 'danger',
      });
      if (!isListingSource) await bagQuery.reload();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const inventory = (
    <div className="space-y-3">
      <InventoryHeader
        capacity={<> {bag?.used ?? '—'} / 40</>}
        actions={
          <Button
            disabled={busy || bagQuery.isRefreshing}
            onClick={() => void bagQuery.reload()}
          >
            刷新
          </Button>
        }
      />
      {bagQuery.error ? <Notice tone="warning">{bagQuery.error}</Notice> : null}
      <InventoryItems
        quickTouchHint
        items={bag?.items ?? []}
        slotProps={(item) => ({
          disabled: !item || busy || bagUnavailable,
          quickOnTouch: true,
          selected: !!item && item.id === selected?.id,
          badge:
            item && !auctionBuyOrderTargetBlockReason(item)
              ? '可选'
              : undefined,
          onQuickAction:
            item && !auctionBuyOrderTargetBlockReason(item)
              ? () => choose(item)
              : undefined,
          children: item
            ? (close) => (
                <>
                  <p className="text-ink-secondary">
                    {auctionBuyOrderTargetBlockReason(item)}
                  </p>
                  <Button
                    disabled={
                      busy ||
                      bagUnavailable ||
                      !!auctionBuyOrderTargetBlockReason(item)
                    }
                    onClick={() => {
                      choose(item);
                      close();
                    }}
                  >
                    以此为收购目标
                  </Button>
                </>
              )
            : undefined,
        })}
      />
    </div>
  );

  const exactTarget = listingSource ? (
    listingItem ? (
      <div className="flex items-center gap-4">
        <div className="w-20 shrink-0">
          <ItemSlot
            className="w-full"
            item={{
              ...listingItem,
              quantity: listingSource.remainingQuantity,
            }}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-semibold">
            收购「{listingSource.itemName}」
          </p>
          <p className="text-ink-secondary text-xs">
            仅接受与这份货单完全相同的物品。
          </p>
          <Button disabled={busy} onClick={onClearSource}>
            更换目标
          </Button>
        </div>
      </div>
    ) : null
  ) : (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <div className="w-20 shrink-0">
          <ItemSlot
            className="w-full"
            item={selected}
            emptyLabel="选择物品"
            disabled={busy}
            onQuickAction={() => setBagOpen(true)}
          >
            {(close) => (
              <Button
                disabled={busy || bagUnavailable}
                onClick={() => {
                  setSelectedRef(undefined);
                  close();
                }}
              >
                移出
              </Button>
            )}
          </ItemSlot>
        </div>
        <div className="min-w-0 space-y-1">
          {selected ? (
            <>
              <p className="truncate text-sm font-semibold">
                收购「{selected.name}」
              </p>
              <p className="text-ink-secondary text-xs">
                只收购与所选物品完全一致的堆叠。
              </p>
            </>
          ) : (
            <p className="text-sm font-semibold">收购目标</p>
          )}
          <Button disabled={busy} onClick={() => setBagOpen(true)}>
            {selected ? '更换物品' : '从背包选择'}
          </Button>
        </div>
      </div>
      {selectedRef && !selected ? (
        <p role="alert" className="text-crimson text-sm">
          所选物品已变化，请重新选择。
        </p>
      ) : null}
    </div>
  );

  const conditionTarget = (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <SelectField
          size="sm"
          label="品质"
          value={conditionQuality}
          onValueChange={(q) => setConditionQuality(q as Quality)}
          disabled={busy}
        >
          {QUALITY_VALUES.filter(isAuctionListableQuality).map((quality) => (
            <SelectOption key={quality} value={quality}>
              {quality}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          size="sm"
          label="类型"
          value={conditionType}
          onValueChange={(value) =>
            setConditionType(value as InventoryMaterialType | 'any')
          }
          disabled={busy}
        >
          <SelectOption value="any">不限类型</SelectOption>
          {INVENTORY_MATERIAL_TYPES.map((type) => (
            <SelectOption key={type} value={type}>
              {MATERIAL_TYPE_NAMES[type]}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          size="sm"
          label="五行"
          value={conditionElement}
          onValueChange={(value) =>
            setConditionElement(value as AuctionMaterialCondition['element'])
          }
          disabled={busy}
        >
          <SelectOption value="any">不限五行</SelectOption>
          <SelectOption value="none">无属性</SelectOption>
          {ELEMENT_VALUES.map((element) => (
            <SelectOption key={element} value={element}>
              {element}属性
            </SelectOption>
          ))}
        </SelectField>
      </div>
      <div className="space-y-1">
        <p className="text-sm">
          收购条件：
          <span className="font-semibold">{conditionLabel}</span>
        </p>
        <p className="text-ink-secondary text-xs">
          背包中符合品质、类型与五行的任意材料均可供货，名称与描述不限。
        </p>
        {conditionBlockReason ? (
          <p className="text-crimson text-sm">{conditionBlockReason}</p>
        ) : null}
      </div>
    </div>
  );

  return (
    <section className="min-w-0 space-y-4" aria-label="发布收购">
      <h2 className="font-semibold">发布收购</h2>
      {!isListingSource && (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="收购方式"
        >
          <ChoiceButton
            pressed={!useCondition}
            disabled={busy}
            onClick={() => setMode('exact')}
          >
            按物品收购
          </ChoiceButton>
          <ChoiceButton
            pressed={useCondition}
            disabled={busy}
            onClick={() => setMode('condition')}
          >
            按条件收购
          </ChoiceButton>
        </div>
      )}
      {isListingSource && useCondition && (
        <Button disabled={busy} onClick={onClearSource}>
          更换目标
        </Button>
      )}
      {useCondition ? conditionTarget : exactTarget}
      {targetDefinitionId && (
        <div className="border-ink/15 space-y-3 border-t pt-3">
          <div className="grid grid-cols-2 gap-3">
            <QuantityInput
              showLabel
              label="收购数量"
              max={maxQuantity}
              value={quantity}
              onValueChange={setQuantity}
              disabled={busy}
            />
            <InputField
              label="单价（灵石／件）"
              type="number"
              inputMode="numeric"
              autoComplete="off"
              min={1}
              max={priceCap}
              value={price}
              onValueChange={setPrice}
              disabled={busy}
            />
          </div>

          <p className="text-ink-secondary text-xs">
            {useCondition ? '条件单价上限' : '单价上限'}{' '}
            <SpiritStones amount={priceCap} /> · 单次最多{' '}
            <span className="font-mono">{maxQuantity}</span> 件
          </p>
          <p className="dark:text-wood text-sm text-amber-800">
            本次冻结{' '}
            {validNumbers ? (
              <SpiritStones amount={total} className="font-semibold" />
            ) : (
              '—'
            )}
            ，撤单或过期后按剩余数量退回。
          </p>

          {currency.data && validNumbers && !affordable ? (
            <p className="text-crimson text-sm">囊中羞涩，灵石不足。</p>
          ) : null}
          {validNumbers && !receiptAllowed ? (
            <p className="text-crimson text-sm">
              收购数量过多，单次成交会超过灵石入账上限，请调低数量。
            </p>
          ) : null}
          <p className="text-ink-secondary text-xs">
            收购单保留 48 小时。成交物品和退回的灵石均通过邮件领取。
          </p>
        </div>
      )}
      {blockReason && <Notice tone="warning">{blockReason}</Notice>}
      <div className="flex justify-end">
        <Button
          variant="primary"
          loading={busy}
          disabled={!canSubmit}
          onClick={() => void submit()}
        >
          确认发布
        </Button>
      </div>
      <Drawer.Root
        open={bagOpen}
        onOpenChange={(open) => {
          if (!open) (() => setBagOpen(false))();
        }}
      >
        <Drawer.Surface title="随身物品" size="sm">
          {inventory}
        </Drawer.Surface>
      </Drawer.Root>
    </section>
  );
}
