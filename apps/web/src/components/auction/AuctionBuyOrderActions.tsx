import {
  InkButton,
  InkDropdownSelect,
  InkQuantityInput,
} from '@app/components/ui';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { useInventoryBag } from '@app/lib/resources/bag';
import type { AuctionBuyOrderView } from '@daoyou/contracts/auction';
import { calculateAuctionSettlement } from '@daoyou/game-rules/auction';
import { useState } from 'react';

export function AuctionBuyOrderActions({
  order,
  ownerId,
  now,
  pendingId,
  onSupply,
  close,
}: {
  order: AuctionBuyOrderView;
  ownerId?: string;
  now: number;
  pendingId: string | null;
  onSupply: (
    order: AuctionBuyOrderView,
    itemId: string,
    revision: number,
    quantity: number,
  ) => Promise<boolean>;
  close: () => void;
}) {
  const isOwner = order.buyerId === ownerId;
  const bagQuery = useInventoryBag(!isOwner);
  const [quantity, setQuantity] = useState('1');
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const supplyableIds = new Set(order.supplyableItems.map((item) => item.id));
  const stacks = [...(bagQuery.data?.items ?? [])]
    .filter((item) => supplyableIds.has(item.id))
    .sort((a, b) => b.quantity - a.quantity);
  const stack = stacks.find((item) => item.id === selectedItemId) ?? stacks[0];
  const maxQuantity = Math.min(order.remainingQuantity, stack?.quantity ?? 0);
  const count = Number(quantity);
  const validQuantity =
    Number.isInteger(count) && count >= 1 && count <= maxQuantity;
  const quote = validQuantity
    ? calculateAuctionSettlement(order.price, count)
    : null;
  const expired = new Date(order.expiresAt).getTime() <= now;
  return (
    <div className="space-y-3 text-sm">
      {isOwner ? (
        <p className="text-ink-secondary">可在「我的收购」管理这笔收购单。</p>
      ) : (
        <>
          {stack ? (
            <div className="space-y-3">
              {stacks.length > 1 ? (
                <InkDropdownSelect
                  showLabel
                  label="供货堆叠"
                  value={stack.id}
                  onChange={setSelectedItemId}
                  disabled={!!pendingId}
                  options={stacks.map((item) => ({
                    value: item.id,
                    label: item.name + ' · ' + item.quantity + '件',
                  }))}
                />
              ) : null}
              <div>
                <InkQuantityInput
                  showLabel
                  fullWidth
                  label="供货数量"
                  max={maxQuantity}
                  value={quantity}
                  onChange={setQuantity}
                  disabled={!!pendingId}
                />
                <p className="text-ink-secondary mt-1">
                  从背包「{stack.name}」扣除，最多可供{' '}
                  <span className="font-mono">{maxQuantity}</span> 件。
                </p>
              </div>
            </div>
          ) : (
            <p className="text-ink-secondary">
              {bagQuery.loading
                ? '正在核对背包……'
                : order.targetMode === 'condition'
                  ? '背包中没有符合收购条件的材料，无法供货。'
                  : '背包中没有与收购目标完全一致的物品，无法供货。'}
            </p>
          )}
          {quote ? (
            <p className="dark:text-wood text-amber-800">
              成交额 <SpiritStones amount={quote.grossAmount} /> · 税费{' '}
              <SpiritStones amount={quote.feeAmount} /> · 实得{' '}
              <SpiritStones
                amount={quote.sellerAmount}
                className="font-semibold"
              />
            </p>
          ) : null}
          <p className="text-ink-secondary">
            收购款通过邮件发放，灵石与物品都需要领取。
          </p>
          <InkButton
            variant="primary"
            disabled={!!pendingId || expired || !stack || !validQuantity}
            pending={pendingId === order.id}
            pendingLabel="处理中……"
            onClick={async () => {
              if (!stack) return;
              if (await onSupply(order, stack.id, stack.revision, count))
                close();
            }}
          >
            供货
          </InkButton>
        </>
      )}
    </div>
  );
}
