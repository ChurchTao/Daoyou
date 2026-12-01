import { InkChoiceButton, InkDropdownSelect } from '@app/components/ui';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import {
  AUCTION_BUY_ORDER_ITEM_TYPES,
  AUCTION_ITEM_TYPES,
  AUCTION_TYPE_NAMES,
  type AuctionItemType,
} from '@daoyou/game-domain/auction';
import type { ReactNode } from 'react';

type TypeFilter = AuctionItemType | 'all';

export function AuctionCatalog({
  orders,
  type,
  category,
  categories,
  quality,
  supportsQuality,
  sort,
  total,
  onQuery,
  children,
}: {
  orders: boolean;
  type: TypeFilter;
  category: string;
  categories: { label: string; value: string }[];
  quality: string;
  supportsQuality: boolean;
  sort: string;
  total?: number;
  onQuery: (updates: Record<string, string | null>) => void;
  children: ReactNode;
}) {
  const types = orders
    ? AUCTION_BUY_ORDER_ITEM_TYPES
    : ([
        'beast',
        ...AUCTION_ITEM_TYPES.filter((type) => type !== 'beast'),
      ] as const);
  const title =
    type === 'all'
      ? orders
        ? '全部收购'
        : '全部货品'
      : AUCTION_TYPE_NAMES[type];

  return (
    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-x-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-x-4">
      <nav
        aria-label="拍卖品类"
        className="border-ink/15 sticky top-1 grid max-h-[min(55dvh,32rem)] gap-1 overflow-y-auto overscroll-contain border-r pr-1.5 sm:pr-3"
      >
        {(['all', ...types] as TypeFilter[]).map((value) => (
          <InkChoiceButton
            key={value}
            selected={type === value}
            className="min-h-11 px-1 py-1.5 text-center"
            onClick={() =>
              onQuery({
                assetType: null,
                itemType: value,
                itemCategory: null,
                itemQuality: null,
              })
            }
          >
            {value === 'all' ? '全部' : AUCTION_TYPE_NAMES[value]}
            {type === value && <span className="sr-only">（已选）</span>}
          </InkChoiceButton>
        ))}
      </nav>
      <section
        className="@container min-w-0 space-y-2"
        aria-label={orders ? '收购货架' : '购买货架'}
      >
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 @min-[28rem]:flex @min-[28rem]:gap-x-3">
          <div className="flex min-w-0 items-baseline gap-x-1.5 @min-[28rem]:mr-auto">
            <h2 className="truncate font-semibold">{title}</h2>
            {total !== undefined && (
              <span className="text-ink-secondary shrink-0 text-xs">
                <span className="font-mono">{total}</span> 单
              </span>
            )}
          </div>
          {(categories.length > 0 || supportsQuality) && (
            <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center justify-end gap-x-3">
              {categories.length > 0 && (
                <InkDropdownSelect
                  label={type === 'beast' ? '灵兽物种' : '小分类'}
                  align="end"
                  value={category}
                  options={[
                    {
                      value: 'all',
                      label: type === 'beast' ? '全部物种' : '全部子类',
                    },
                    ...categories,
                  ]}
                  onChange={(itemCategory) => onQuery({ itemCategory })}
                />
              )}
              {supportsQuality && (
                <InkDropdownSelect
                  label="品级"
                  align="end"
                  value={quality}
                  options={[
                    { value: 'all', label: '全部品级' },
                    ...QUALITY_VALUES.map((q) => ({ value: q, label: q })),
                  ]}
                  onChange={(itemQuality) => onQuery({ itemQuality })}
                />
              )}
            </div>
          )}
          <InkDropdownSelect
            label="货架排序"
            align="end"
            value={sort}
            options={[
              ...(!orders ? [{ value: 'price_asc', label: '单价 ↑' }] : []),
              {
                value: 'price_desc',
                label: orders ? '收购价 ↓' : '单价 ↓',
              },
              { value: 'latest', label: orders ? '最新发布' : '最新上架' },
            ]}
            onChange={(sortBy) => onQuery({ sortBy })}
          />
        </header>
        {children}
      </section>
    </div>
  );
}
