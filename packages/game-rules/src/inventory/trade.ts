import { findItemDefinition } from '@daoyou/game-content/items';
import type { BeastLineup, SummonedBeast } from '@daoyou/game-domain/beasts';

/** Beijing midnight bounds both the settlement query and the Redis reset. */
export function tradeDay(at: Date) {
  const day = new Date(at.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
  const start = new Date(`${day}T00:00:00+08:00`);
  return { day, start, end: new Date(start.getTime() + 86400_000) };
}

export function remainingActiveTrades(
  completed: number,
  baseline: number,
  limit: number,
) {
  return Math.max(0, limit - Math.max(0, completed - baseline));
}

export function tradeItemBlockReason(item: {
  location: string;
  equipped?: boolean;
  isLocked?: boolean;
  definitionId: string;
  instanceData: unknown;
}) {
  if (item.isLocked) return '道装已锁定，请先解锁';
  if (item.location !== 'bag' || item.equipped)
    return '只能交易随身未穿戴的物品';
  const definition = findItemDefinition(item.definitionId);
  if (!definition) return '无法交易此物品';
  if (definition.kind === 'consumable') {
    const facts = item.instanceData as { spec?: { kind?: string } } | null;
    if (!['pill', 'spirit_fruit'].includes(facts?.spec?.kind ?? ''))
      return '消耗品仅可交易丹药与灵果';
  }
  return null;
}

export function tradeBeastBlockReason(
  beast: SummonedBeast,
  lineup: BeastLineup,
) {
  if (beast.isLocked) return '请先解锁灵兽';
  if (lineup.leadBeastId === beast.id) return '请先取消首发';
  if (!lineup.carriedBeastIds.includes(beast.id))
    return '只能交易灵兽袋中的灵兽';
  if (beast.revision >= 100000) return '灵兽版本已达上限';
  return null;
}
