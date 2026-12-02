import { BeastTradeDetails } from '@app/components/feature/beasts/BeastTradePreview';
import { ItemSlot, ItemSlotFace } from '@app/components/feature/items/ItemSlot';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import {
  InkButton,
  InkDetailDrawer,
  InkDropdownSelect,
  InkInput,
  InkNotice,
  InkQuantityInput,
} from '@app/components/ui';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import {
  AuctionBeastListSchema,
  AuctionListSchema,
} from '@daoyou/contracts/auction';
import type { FriendCultivatorSummary } from '@daoyou/contracts/friends';
import type { InventoryView } from '@daoyou/contracts/inventory';
import { AUCTION_MAX_UNIT_PRICE } from '@daoyou/game-domain/auction';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import {
  auctionItemPriceCap,
  auctionListingStackLimit,
  calculateAuctionSettlement,
} from '@daoyou/game-rules/auction';
import { useEffect, useRef, useState } from 'react';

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
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [target, setTarget] = useState('');
  const [friends, setFriends] = useState<FriendCultivatorSummary[]>();
  const [friendsError, setFriendsError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ key: string; id: string }>(undefined);
  const { mutate } = useResourceMutation();
  const { pushToast } = useInkUI();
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
  const valid =
    !!quote &&
    !block &&
    (visibility === 'public' ||
      (!friendsError && friends?.some((f) => f.id === target)));
  useEffect(() => {
    if (visibility !== 'private') return;
    const controller = new AbortController();
    void apiFetch('/api/friends', { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? '好友读取失败');
        if (!controller.signal.aborted) setFriends(data.friends);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setFriendsError(e.message);
      });
    return () => controller.abort();
  }, [visibility]);
  async function submit() {
    if (pending.current || !valid) return;
    const common = {
      price: unit,
      visibility,
      ...(visibility === 'private' ? { targetCultivatorId: target } : {}),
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
      setError('请核对寄售数量、单价与专属道友。');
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
      pushToast({ message: result.message, tone: 'success' });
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
    <InkDetailDrawer
      isOpen
      size="sm"
      title={`寄售 · ${name}`}
      headerContent={
        <div className="flex min-w-0 items-center gap-2">
          {item && (
            <ItemSlot
              className="size-11 shrink-0"
              item={item}
              customTrigger={{
                label: `查看${name}`,
                render: (slot) => <ItemSlotFace item={slot} hideName />,
              }}
            />
          )}
          <div className="min-w-0">
            <p className="text-ink-secondary text-xs">寄售</p>
            <p className="font-semibold wrap-anywhere">{name}</p>
          </div>
        </div>
      }
      bodyClassName="py-3"
      onClose={() => {
        if (!pending.current) onClose();
      }}
      closeLabel="取消"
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
          <InkButton
            className="ml-auto"
            variant="primary"
            pending={busy}
            disabled={!valid || busy}
            onClick={() => void submit()}
          >
            确认上架
          </InkButton>
        </div>
      }
    >
      <div className="space-y-3">
        {asset.kind === 'beast' && (
          <details>
            <summary className="cursor-pointer text-sm">灵兽详情</summary>
            <BeastTradeDetails beast={asset.beast} />
          </details>
        )}
        <div
          className={
            max > 1
              ? 'grid grid-cols-[minmax(0,1fr)_minmax(9.5rem,1fr)] items-start gap-3'
              : undefined
          }
        >
          <InkInput
            size="sm"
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
            onChange={setPrice}
            disabled={busy}
            error={price && !validPrice ? '请输入范围内的正整数。' : undefined}
          />
          {max > 1 && (
            <InkQuantityInput
              showLabel
              fullWidth
              label="寄售数量"
              max={max}
              value={quantity}
              onChange={setQuantity}
              error={!validCount ? `可寄售 1 至 ${max} 件。` : undefined}
              disabled={busy}
            />
          )}
        </div>
        <div className="border-ink/15 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-5 border-t pt-3">
          <InkDropdownSelect
            showLabel
            label="寄售范围"
            value={visibility}
            onChange={(v) => {
              setVisibility(v === 'private' ? 'private' : 'public');
              setFriendsError('');
            }}
            disabled={busy}
            options={[
              { value: 'public', label: '公开寄售' },
              { value: 'private', label: '好友专属' },
            ]}
          />
          {visibility === 'private' && (
            <InkDropdownSelect
              showLabel
              label="专属道友"
              value={target}
              onChange={setTarget}
              disabled={busy || !friends?.length}
              error={friendsError || undefined}
              options={[
                {
                  value: '',
                  label: !friends
                    ? '正在读取好友……'
                    : friends.length
                      ? '选择好友'
                      : '暂无好友可选',
                },
                ...(friends ?? []).map((f) => ({
                  value: f.id,
                  label: `${f.name} · ${f.realm}${f.realmStage}`,
                })),
              ]}
            />
          )}
          {visibility === 'private' && (
            <p className="text-ink-secondary col-span-2 text-xs">
              上架消耗 1 张随身拍卖行贵宾符。
            </p>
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
        {(block || error) && (
          <InkNotice tone="warning">{block || error}</InkNotice>
        )}
      </div>
    </InkDetailDrawer>
  );
}
