import { StatusLabel } from '@app/components/design-system/badge';
import { tierColorMap } from '@app/components/design-system/badge-colors';
import { ItemPreviewView } from '@app/components/feature/items/ItemPreviewView';
import {
  ItemSlot,
  PreviewSlot,
  type SlotItem,
} from '@app/components/feature/items/ItemSlot';
import type { ItemPreviewModel } from '@app/components/feature/items/presentation/types';
import { SpiritStones } from '@app/components/ui/SpiritStones';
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

type Actions = (
  order: AuctionBuyOrderView,
  close: () => void,
  focusTrigger: () => void,
) => ReactNode;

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
    description: '材料名称与描述不限。',
  };
}

function OrderCard({
  order,
  now,
  actions,
}: {
  order: AuctionBuyOrderView;
  now: number;
  actions: Actions;
}) {
  const filled = order.status === 'filled';
  const expired = !filled && new Date(order.expiresAt).getTime() <= now;
  const label = `查看收购单：${order.itemName}，单价${order.price}灵石，剩余${order.remainingQuantity}件`;
  const trigger = {
    label,
    render: (item: SlotItem) => (
      <AuctionShelfItem
        item={item}
        price={order.price}
        badge={
          filled
            ? { text: '已成交', tone: 'good' as const }
            : expired
              ? { text: '已过期' }
              : order.owned
                ? { text: '我', tone: 'info' as const }
                : order.targetMode === 'condition'
                  ? { text: '条件' }
                  : { text: '同款' }
        }
      />
    ),
  };
  function orderDetails(close: () => void, focusTrigger: () => void) {
    const minutes = Math.max(
      0,
      Math.ceil((new Date(order.expiresAt).getTime() - now) / 60_000),
    );
    return (
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p>
            收购单价 <SpiritStones amount={order.price} />
            ／件
          </p>
          <StatusLabel tone={filled ? 'good' : 'neutral'}>
            {filled
              ? '已成交'
              : expired
                ? '已过期'
                : `距结束 ${Math.floor(minutes / 60)}时${minutes % 60}分`}
          </StatusLabel>
        </div>
        {order.owned && (
          <p>
            已成交{' '}
            <span className="font-mono">
              {order.initialQuantity - order.remainingQuantity}
            </span>{' '}
            件
            {order.targetMode === 'exact' && (
              <>
                {' '}
                · 剩余{' '}
                <span className="font-mono">{order.remainingQuantity}</span> 件
              </>
            )}
          </p>
        )}
        {!order.owned && order.targetMode === 'exact' && (
          <p>
            剩余 <span className="font-mono">{order.remainingQuantity}</span> 件
          </p>
        )}
        {!filled && !expired && actions(order, close, focusTrigger)}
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
      renderPreview={(close, focusTrigger) => (
        <ItemPreviewView
          model={model}
          close={close}
          actions={orderDetails(close, focusTrigger)}
        />
      )}
    />
  );
}
export function AuctionBuyOrders({
  orders,
  now,
  actions,
}: {
  orders: AuctionBuyOrderView[];
  now: number;
  actions: Actions;
}) {
  return (
    <AuctionShelfGrid>
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} now={now} actions={actions} />
      ))}
    </AuctionShelfGrid>
  );
}
