import { ChoiceButton } from '@app/components/design-system/choices';
import {
  HorizontalScroll,
  VerticalScroll,
} from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import {
  AUCTION_BUY_ORDER_ITEM_TYPES,
  AUCTION_ITEM_TYPES,
  AUCTION_TYPE_NAMES,
  type AuctionItemType,
} from '@daoyou/game-domain/auction';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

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
  const catalogRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const catalog = catalogRef.current;
    if (!catalog) return;
    const updateTop = () => {
      // Use the document offset so scrolling the page never resizes the shelf.
      let top = 0;
      for (let node: HTMLElement | null = catalog; node;) {
        top += node.offsetTop;
        node =
          node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
      }
      catalog.style.setProperty('--auction-catalog-top', `${top}px`);
    };
    updateTop();
    const observer = new ResizeObserver(updateTop);
    for (let node = catalog.parentElement; node; node = node.parentElement) {
      observer.observe(node);
    }
    return () => observer.disconnect();
  }, []);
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

  const categoryButtons = (['all', ...types] as TypeFilter[]).map((value) => (
    <ChoiceButton
      key={value}
      pressed={type === value}
      className="min-h-11 shrink-0 px-3 py-1 text-center whitespace-nowrap md:px-1"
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
    </ChoiceButton>
  ));

  return (
    <div
      ref={catalogRef}
      className="flex h-[max(10rem,calc(100svh-var(--auction-catalog-top)-var(--game-bottom-offset)-0.5rem))] min-w-0 flex-col gap-2 md:grid md:h-auto md:grid-cols-[7rem_minmax(0,1fr)] md:items-start md:gap-x-4"
    >
      <nav aria-label="拍卖品类" className="sticky top-1 hidden md:block">
        <VerticalScroll
          label="品类列表"
          indicator="fade"
          viewportClassName="max-h-[min(55dvh,32rem)]"
          contentClassName="grid gap-1"
        >
          {categoryButtons}
        </VerticalScroll>
      </nav>
      <section
        className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-2"
        aria-label={orders ? '收购货架' : '购买货架'}
      >
        <header className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 @min-[28rem]:gap-x-3">
          <div className="mr-auto flex min-w-0 shrink-0 items-baseline gap-1">
            <h2
              className="truncate text-sm font-semibold @min-[28rem]:text-base"
              title={title}
            >
              {title}
            </h2>
            {total !== undefined && (
              <span className="text-ink-secondary shrink-0 text-xs">
                <span className="font-mono">{total}</span> 单
              </span>
            )}
          </div>
          {categories.length > 0 && (
            <SelectField
              size="sm"
              aria-label={type === 'beast' ? '灵兽物种' : '小分类'}
              containerClassName="max-w-full"
              value={category}
              onValueChange={(itemCategory) => onQuery({ itemCategory })}
            >
              <SelectOption value="all">
                {type === 'beast' ? '全部物种' : '全部子类'}
              </SelectOption>
              {categories.map(({ value, label }) => (
                <SelectOption key={value} value={value}>
                  {label}
                </SelectOption>
              ))}
            </SelectField>
          )}
          {supportsQuality && (
            <SelectField
              size="sm"
              aria-label="品级"
              value={quality}
              onValueChange={(itemQuality) => onQuery({ itemQuality })}
            >
              <SelectOption value="all">全部品级</SelectOption>
              {QUALITY_VALUES.map((quality) => (
                <SelectOption key={quality} value={quality}>
                  {quality}
                </SelectOption>
              ))}
            </SelectField>
          )}
          <SelectField
            size="sm"
            aria-label="货架排序"
            value={sort}
            onValueChange={(sortBy) => onQuery({ sortBy })}
          >
            {!orders && <SelectOption value="price_asc">单价 ↑</SelectOption>}
            <SelectOption value="price_desc">
              {orders ? '收购价 ↓' : '单价 ↓'}
            </SelectOption>
            <SelectOption value="latest">
              {orders ? '最新发布' : '最新上架'}
            </SelectOption>
          </SelectField>
        </header>
        <VerticalScroll
          label="拍卖货架"
          className="max-md:flex-1"
          contentClassName="space-y-2 max-md:pr-2"
        >
          {children}
        </VerticalScroll>
      </section>
      <nav
        aria-label="拍卖品类"
        className="bg-paper border-ink/15 min-w-0 shrink-0 border-t py-1 md:hidden"
      >
        <HorizontalScroll ariaLabel="品类列表" contentClassName="gap-1">
          {categoryButtons}
        </HorizontalScroll>
      </nav>
    </div>
  );
}
