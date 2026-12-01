import { ItemPreviewView } from '@app/components/feature/items/ItemPreviewView';
import {
  ItemSlot,
  PreviewSlot,
  type SlotItem,
} from '@app/components/feature/items/ItemSlot';
import type { ItemPreviewModel } from '@app/components/feature/items/presentation/types';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { tierColorMap } from '@app/components/ui/inkBadgeTiers';
import type { AuctionBuyOrderView } from '@daoyou/contracts/auction';
import { type AuctionMaterialCondition } from '@daoyou/game-domain/auction';
import {
  MATERIAL_TYPE_NAMES,
  type MaterialType,
} from '@daoyou/game-domain/inventory';
import type { ReactNode } from 'react';
import {
  AuctionShelfGrid,
  AuctionShelfItem,
  auctionShelfButtonClass,
} from './AuctionShelfItem';

type Actions = (order: AuctionBuyOrderView, close: () => void) => ReactNode;

const MATERIAL_TYPE_ICONS: Record<MaterialType, string> = {
  seed: '🌱',
  herb: '🌿',
  ore: '🪨',
  tcdb: '💎',
  aux: '🧵',
  monster: '🦴',
  gongfa_manual: '📚',
  skill_manual: '📖',
};

function elementLabel(element: AuctionMaterialCondition['element']) {
  if (element === 'any') return '不限';
  if (element === 'none') return '无属性';
  return `${element}属性`;
}

function conditionPreviewModel(
  order: Extract<AuctionBuyOrderView, { targetMode: 'condition' }>,
): ItemPreviewModel {
  const { condition } = order;
  return {
    title: order.itemName,
    icon: condition.type ? MATERIAL_TYPE_ICONS[condition.type] : '🧺',
    titleColor: tierColorMap[condition.quality],
    header: [
      { kind: 'status', value: '条件收购' },
      { kind: 'quantity', label: '剩余', value: order.remainingQuantity },
    ],
    sections: [
      {
        title: '收购条件',
        entries: [
          { kind: 'line', label: '品质', value: condition.quality },
          {
            kind: 'line',
            label: '类型',
            value: condition.type
              ? MATERIAL_TYPE_NAMES[condition.type]
              : '不限',
          },
          {
            kind: 'line',
            label: '五行',
            value: elementLabel(condition.element),
          },
        ],
      },
    ],
    description: '背包中符合条件、名称与描述不限的材料均可供货。',
  };
}

function OrderCard({
  order,
  ownerId,
  now,
  actions,
}: {
  order: AuctionBuyOrderView;
  ownerId?: string;
  now: number;
  actions: Actions;
}) {
  const own = order.buyerId === ownerId;
  const expired = new Date(order.expiresAt).getTime() <= now;
  const available = Math.min(order.supplyableQuantity, order.remainingQuantity);
  const label = `查看收购单：${order.itemName}，单价${order.price}灵石`;
  const trigger = {
    label,
    render: (item: SlotItem) => (
      <AuctionShelfItem
        item={item}
        price={order.price}
        badge={
          expired
            ? '已过期'
            : own
              ? '我的'
              : order.targetMode === 'condition'
                ? '条件'
                : '同款'
        }
      />
    ),
  };
  function orderDetails(close: () => void) {
    const minutes = Math.max(
      0,
      Math.ceil((new Date(order.expiresAt).getTime() - now) / 60_000),
    );
    return (
      <div className="space-y-3 text-sm">
        <div className="text-ink-secondary flex flex-wrap gap-x-3">
          <span>
            求购者：{order.buyerName}
            {own ? '（我）' : ''}
          </span>
          <span className={expired ? 'text-crimson' : undefined}>
            {expired
              ? '已过期'
              : `剩余 ${Math.floor(minutes / 60)}时${minutes % 60}分`}
          </span>
        </div>
        <p>
          收购单价 <SpiritStones amount={order.price} />
          ／件 · 剩余{' '}
          <span className="font-mono">{order.remainingQuantity}</span> 件
        </p>
        {!own && !expired && available > 0 && (
          <p className="text-teal">
            背包可供 <span className="font-mono">{available}</span> 件
          </p>
        )}
        {actions(order, close)}
      </div>
    );
  }
  if (order.targetMode === 'exact') {
    return (
      <ItemSlot
        item={{ ...order.item, quantity: order.remainingQuantity }}
        className={auctionShelfButtonClass}
        quantityLabel="库存"
        customTrigger={trigger}
      >
        {orderDetails}
      </ItemSlot>
    );
  }
  const model = conditionPreviewModel(order);
  return (
    <PreviewSlot
      item={{
        name: order.itemName,
        quantity: order.remainingQuantity,
        icon: model.icon,
        color: model.titleColor ?? '',
      }}
      className={auctionShelfButtonClass}
      customTrigger={trigger}
      renderPreview={(close) => (
        <ItemPreviewView
          model={model}
          close={close}
          actions={orderDetails(close)}
        />
      )}
    />
  );
}
export function AuctionBuyOrders({
  orders,
  ownerId,
  now,
  actions,
}: {
  orders: AuctionBuyOrderView[];
  ownerId?: string;
  now: number;
  actions: Actions;
}) {
  return (
    <AuctionShelfGrid>
      {orders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          ownerId={ownerId}
          now={now}
          actions={actions}
        />
      ))}
    </AuctionShelfGrid>
  );
}
