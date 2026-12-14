import type { BattleContext } from './context.js';
import { EventType } from './enums.js';
import { readMemory, storeMemory } from './memory.js';
import type { Unit } from './types.js';

export function spendRoundFact(ctx: BattleContext, unit: Unit, key: string): boolean {
  if (readMemory(unit, key) === ctx.state.round) return false;
  storeMemory(unit, key, ctx.state.round, ctx.state.round, 1);
  return true;
}

export function resolveChance(ctx: BattleContext, branchId: string, source: Unit, probability: number, target?: Unit): boolean {
  return recordChance(ctx, branchId, source, Math.min(1, Math.max(0, probability)), target);
}

/** Records a chance already computed by settlement, with its original report value. */
export function recordChance(ctx: BattleContext, branchId: string, source: Unit, chance: number, target?: Unit): boolean {
  const success = ctx.rng.chance(chance);
  ctx.emit({ type: EventType.ChanceResolved, branchId, sourceId: source.id, targetId: target?.id, chance, success });
  return success;
}
