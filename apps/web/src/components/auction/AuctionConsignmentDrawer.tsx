import { Button } from '@app/components/design-system/button';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { QuantityInput } from '@app/components/design-system/quantity-input';
import { Toast } from '@app/components/design-system/toast';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { ItemSlot, ItemSlotFace } from '@app/components/feature/items/ItemSlot';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import {
  AuctionBeastListSchema,
  AuctionListSchema,
} from '@daoyou/contracts/auction';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { AUCTION_MAX_UNIT_PRICE } from '@daoyou/game-domain/auction';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import {
  auctionItemPriceCap,
  auctionListingStackLimit,
  calculateAuctionSettlement,
} from '@daoyou/game-rules/auction';
import { useRef, useState } from 'react';

export type ConsignmentAsset =
  | { kind: 'item'; item: InventoryView['items'][number] }
  | { kind: 'beast'; beast: SummonedBeast };

export function AuctionConsignmentDrawer({
  asset,
  block,
  onClose,
  onListed,
  onReload,
}: {
  asset: ConsignmentAsset;
  block: string;
  onClose: () => void;
  onListed: () => void;
  onReload: () => void;
}) {
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [beastDetailsOpen, setBeastDetailsOpen] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();
  const item = asset.kind === 'item' ? asset.item : null;
  const cap = item ? auctionItemPriceCap(item) : AUCTION_MAX_UNIT_PRICE;
  const max = item
    ? Math.min(item.quantity, auctionListingStackLimit(item.definitionId))
    : 1;
  const count = Number(quantity);
  const unit = Number(price);
  const validCount = Number.isInteger(count) && count > 0 && count <= max;
  const validPrice = Number.isInteger(unit) && unit > 0 && unit <= cap;
  const quote =
    validCount && validPrice ? calculateAuctionSettlement(unit, count) : null;
  const valid = !!quote && !block;
  async function submit() {
    if (pending.current || !valid) return;
    const common = {
      price: unit,
      visibility: 'public',
    };
    const body =
      asset.kind === 'item'
        ? {
            ...common,
            itemId: asset.item.id,
            revision: asset.item.revision,
            quantity: count,
          }
        : {
            ...common,
            beastId: asset.beast.id,
            expectedRevision: asset.beast.revision,
          };
    const key = JSON.stringify(body);
    if (attempt.current?.key !== key)
      attempt.current = { key, id: crypto.randomUUID() };
    const schema =
      asset.kind === 'item' ? AuctionListSchema : AuctionBeastListSchema;
    const request = schema.safeParse({
      ...body,
      requestId: attempt.current.id,
    });
    if (!request.success) {
      setError('请核对寄售数量与单价。');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await mutate<{ message: string }>(
        apiFetch(
          asset.kind === 'item'
            ? '/api/auction/list'
            : '/api/auction/list-beast',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request.data),
          },
        ),
      );
      addToast({ title: result.message, type: 'success' });
      onListed();
    } catch (e) {
      setError(e instanceof Error ? e.message : '上架失败');
      onReload();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const name = asset.kind === 'item' ? asset.item.name : asset.beast.name;
  return (
    <Drawer.Root
      busy={busy}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!pending.current) onClose();
          })();
      }}
    >
      <Drawer.Surface
        layout="workspace"
        size="sm"
        title="寄售"
        header={{
          kind: 'identity',
          name,
          detail: asset.kind === 'beast' ? '灵兽寄售' : '物品寄售',
          image:
            asset.kind === 'item' ? (
              <ItemSlot
                className="size-11 shrink-0"
                item={asset.item}
                customTrigger={{
                  label: `查看${name}`,
                  render: (slot) => <ItemSlotFace item={slot} hideName />,
                }}
              />
            ) : (
              <BeastIcon
                speciesId={asset.beast.speciesId}
                isMutant={asset.beast.isMutant}
                className="text-5xl"
              />
            ),
        }}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            {quote && (
              <span className="text-sm">
                预计实收{' '}
                <SpiritStones
                  className="font-semibold"
                  amount={quote.sellerAmount}
                />
              </span>
            )}
            <Button
              className="ml-auto"
              variant="primary"
              loading={busy}
              disabled={!valid || busy}
              onClick={() => void submit()}
            >
              确认上架
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div
            className={
              max > 1
                ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] items-start gap-x-5 gap-y-3'
                : undefined
            }
          >
            <InputField
              size="lg"
              inputMode="numeric"
              hint={
                <>
                  单价上限 <SpiritStones amount={cap} />
                </>
              }
              label={item ? '单价（灵石／件）' : '单价（灵石／只）'}
              type="number"
              min={1}
              max={cap}
              value={price}
              onValueChange={setPrice}
              disabled={busy}
              error={
                price && !validPrice ? '请输入范围内的正整数。' : undefined
              }
            />
            {max > 1 && (
              <QuantityInput
                showLabel
                label="寄售数量"
                max={max}
                value={quantity}
                onValueChange={setQuantity}
                error={!validCount ? `可寄售 1 至 ${max} 件。` : undefined}
                disabled={busy}
              />
            )}
          </div>
          {quote && (
            <p className="border-ink/15 flex flex-wrap items-baseline gap-x-1 border-t pt-2 text-sm">
              成交额 <SpiritStones amount={quote.grossAmount} /> · 预计税费{' '}
              <SpiritStones amount={quote.feeAmount} />
            </p>
          )}
          <p className="text-ink-secondary text-xs leading-5">
            {max > 1 && '分次成交按每次交易计税。'}
            {asset.kind === 'beast' && '上架后灵兽暂离灵兽仓。'}寄售 48
            小时，成交款与未售货品通过邮件领取。
          </p>
          {(block || error) && <Notice tone="warning">{block || error}</Notice>}
          {asset.kind === 'beast' && (
            <Disclosure
              onToggle={(event) => {
                if (event.target === event.currentTarget) {
                  setBeastDetailsOpen(event.currentTarget.open);
                }
              }}
            >
              <DisclosureSummary>灵兽详情</DisclosureSummary>
              {/* WebKit can lay out container-relative skill text at zero width while details are closed. */}
              {beastDetailsOpen && (
                <div className="mt-2">
                  <BeastTradeDetails beast={asset.beast} />
                </div>
              )}
            </Disclosure>
          )}
        </div>
      </Drawer.Surface>
    </Drawer.Root>
  );
}
