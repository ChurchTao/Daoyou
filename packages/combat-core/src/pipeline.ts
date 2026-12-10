/**
 * 回合管线：锁指令 → 防御/保护生效 → 按速度结算行动及行动尾钩。
 */
import { cancelDefensiveWindow, prepareDefensiveCommands, resolveAction, turnOrder } from "./action.js"
import type { BattleContext } from "./context.js"
import { EventType, UnitKind } from "./enums.js"
import { isStanding } from './units.js';

export function resolveRoundActions(ctx: BattleContext, afterAction?: () => void): void {
  const order = turnOrder(ctx)
  const unitIds = order.map(unit => unit.id)
  ctx.turnOrderIds = unitIds
  ctx.pendingActionIds = new Set(unitIds)
  ctx.firstStandingPlayerId = order.find(unit => unit.kind === UnitKind.Player && isStanding(unit))?.id;
  ctx.emit({ type: EventType.TurnOrder, unitIds: [...unitIds] })
  const defensiveCommands = prepareDefensiveCommands(ctx, order, afterAction)
  for (const [id, preparation] of defensiveCommands)
    if (preparation === 'completed') ctx.pendingActionIds.delete(id)
  for (const unit of order) {
    if (ctx.state.result) break
    ctx.pendingActionIds.delete(unit.id)
    resolveAction(ctx, unit, defensiveCommands.get(unit.id))
    defensiveCommands.delete(unit.id)
    afterAction?.()
  }
  // The battle may end before a prepared defender reaches its ordinary tail.
  // Notify lifecycle observers of cancellation; passive effects must not run.
  for (const unit of order) {
    if (!defensiveCommands.has(unit.id)) continue
    cancelDefensiveWindow(ctx, unit)
  }
  ctx.pendingActionIds = undefined
  ctx.turnOrderIds = undefined
}
