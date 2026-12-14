import { DisclosureButton } from '@app/components/design-system/disclosure';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import type { AuctionSupplyMarketQuote } from '@daoyou/contracts/auction';
import { useId, useState } from 'react';

export function AuctionSupplyPriceTable({
  market,
  previewing,
  updating,
}: {
  market: AuctionSupplyMarketQuote;
  previewing: boolean;
  updating: boolean;
}) {
  const priceRowsId = useId();
  const [expanded, setExpanded] = useState(false);
  const available = new Map(
    market.buyLevels.map((level) => [level.unitPrice, level.quantity]),
  );
  const sold = new Map(
    market.levels.map((level) => [level.unitPrice, level.quantity]),
  );
  // Fills can extend beyond the market depth included in buyLevels.
  const prices = [...new Set([...available.keys(), ...sold.keys()])].sort(
    (a, b) => b - a,
  );
  const nextPrice = prices.find((price) => !sold.has(price));
  const visiblePrices = prices.filter(
    (price) => sold.has(price) || price === nextPrice,
  );
  const hasOtherPrices = previewing && visiblePrices.length < prices.length;

  return (
    <div>
      <table aria-busy={updating} className="w-full text-right text-sm">
        <caption className="text-ink pb-1.5 text-left font-semibold">
          当前收购单
        </caption>
        <thead className="border-ink/15 text-ink-secondary border-b text-xs">
          <tr>
            <th scope="col" className="py-1.5 text-left font-normal">
              单价（灵石）
            </th>
            <th scope="col" className="px-1 py-1.5 font-normal">
              该价可收
            </th>
            <th scope="col" className="py-1.5 font-normal">
              本次卖出
            </th>
          </tr>
        </thead>
        <tbody id={priceRowsId}>
          {(!previewing || expanded ? prices : visiblePrices).map((price) => {
            const fill = sold.get(price);
            const depth = available.get(price);
            return (
              <tr
                key={price}
                className={
                  previewing && fill ? 'text-ink' : 'text-ink-secondary'
                }
              >
                <th scope="row" className="py-1.5 text-left font-normal">
                  <SpiritStones amount={price} />
                </th>
                <td className="px-1 py-1.5">
                  <span className="font-mono">
                    {depth === undefined ? '≥' : ''}
                    {(depth ?? fill)?.toLocaleString()}
                  </span>{' '}
                  件
                </td>
                <td className="py-1.5">
                  {updating ? (
                    '…'
                  ) : previewing && fill ? (
                    <span className="text-teal font-semibold">
                      <span className="font-mono">{fill.toLocaleString()}</span>{' '}
                      件
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasOtherPrices && (
        <DisclosureButton
          expanded={expanded}
          aria-controls={priceRowsId}
          onClick={() => setExpanded((value) => !value)}
        >
          其他收购价
        </DisclosureButton>
      )}
      {market.hasMoreBuyLevels && (expanded || !hasOtherPrices) && (
        <p className="text-ink-secondary text-xs">
          可收数量仅列最高 {market.buyLevels.length}{' '}
          档，后续档位显示已匹配的下限。
        </p>
      )}
    </div>
  );
}
