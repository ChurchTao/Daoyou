import type { BattleContext } from './context.js';
import { EventType } from './enums.js';
import type { Unit } from './types.js';

export function spendRoundFact(ctx: BattleContext, unit: Unit, key: string): boolean {
  const facts = unit.combatFacts ??= {};
  if (facts[key] === ctx.state.round) return false;
  facts[key] = ctx.state.round;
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
