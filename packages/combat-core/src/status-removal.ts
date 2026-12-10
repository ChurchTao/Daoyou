import { consumeBarrier, detachStatusBarrier } from './barriers.js';
import { MIN_MAX_HP } from './constants.js';
import type { BattleContext } from './context.js';
import { EventType, HookName, StatusFlag, StatusRemoveReason } from './enums.js';
import { recordHpLoss } from './hp-loss.js';
import type { StatusId, StatusInstance, Unit } from './types.js';
import { recoverableHp } from './units.js';

export function removeStatus(
  ctx: BattleContext,
  unit: Unit,
  statusId: StatusId,
  reason: string,
  sourceId?: string,
  remover?: Unit,
): void {
  const instances = unit.statuses.filter(
    (s) => s.id === statusId && (!sourceId || s.sourceId === sourceId),
  );
  for (const instance of instances) removeStatusInstance(ctx, unit, instance, reason, remover);
}

export function removeStatusInstance(
  ctx: BattleContext, unit: Unit, inst: StatusInstance, reason: string, remover?: Unit,
): void {
  if (!unit.statuses.includes(inst)) return;
  if (inst.attrMods.maxHp) {
    unit.attrs.maxHp = Math.max(
      MIN_MAX_HP,
      unit.attrs.maxHp - inst.attrMods.maxHp,
    );
    unit.wound = Math.min(unit.wound, unit.attrs.maxHp - 1);
    const hpBefore = unit.attrs.hp;
    if (unit.attrs.hp > recoverableHp(unit))
      unit.attrs.hp = recoverableHp(unit);
    recordHpLoss(ctx, unit, hpBefore - unit.attrs.hp);
  }
  unit.statuses = unit.statuses.filter((s) => s !== inst);
  const def = ctx.statusDefs.get(inst.id);
  detachStatusBarrier(ctx, unit, inst.id, inst.sourceId, reason);
  if (def?.physicalGuard?.barrierId && reason === StatusRemoveReason.Dispel)
    consumeBarrier(ctx, unit, def.physicalGuard.barrierId);
  ctx.emit({
    type: EventType.StatusRemoved,
    unitId: unit.id,
    statusId: inst.id,
    reason,
    ...(def?.sourceBound ? { sourceId: inst.sourceId } : {}),
  });
  ctx.hooks.emit(HookName.OnStatusRemoved, {
    source: ctx.state.units.find((u) => u.id === inst.sourceId),
    target: unit,
    removedStatusKind: inst.kind,
    removedStatusId: inst.id,
    removedStatusSourceId: inst.sourceId,
    removedStatusRounds: inst.remainingRounds,
    removedStatusSkillLevel: inst.appliedSkillLevel ?? inst.tickSkillLevel ?? inst.transitionSkillLevel ?? 0,
    removedStatusCategory: def?.category,
    removedStatusDispellable: def?.dispellable !== false,
    removedStatusWasSeal: def?.isSeal === true,
    removedStatusFlags: Object.values(StatusFlag).filter(flag => Boolean(def?.[flag])),
    statusRemovedByAlly: remover ? remover.side === unit.side : false,
    statusRemoveReason: reason,
  });
  for (const linked of def?.removeLinkedStatuses ?? []) removeStatus(ctx, unit, linked, StatusRemoveReason.Consumed);
}

/** Settles in selection order and returns the selected instances still present at their removal step. */
export function dispelStatuses(
  ctx: BattleContext, target: Unit, selected: readonly StatusInstance[], remover?: Unit,
  options: { matchReplacement?: boolean; succeeds?: (status: StatusInstance) => boolean; immunityRounds?: number } = {},
): StatusInstance[] {
  const removed: StatusInstance[] = [];
  for (const status of selected) {
    const present = target.statuses.includes(status);
    if ((!present && !options.matchReplacement) || (options.succeeds && !options.succeeds(status))) continue;
    if (options.matchReplacement) removeStatus(ctx, target, status.id, StatusRemoveReason.Dispel, status.sourceId, remover);
    else removeStatusInstance(ctx, target, status, StatusRemoveReason.Dispel, remover);
    if (present && !target.statuses.includes(status)) removed.push(status);
    if (options.immunityRounds !== undefined)
      (target.flags.statusImmunityThroughRound ??= {})[status.kind] = ctx.state.round + options.immunityRounds;
  }
  return removed;
}

export function breakStatusesOnDamage(ctx: BattleContext, unit: Unit, hpDamage = 1): void {
  const broken = unit.statuses.filter(
    (s) => {
      const def = ctx.statusDefs.get(s.id);
      return def?.breakOnDamage && hpDamage > (def.breakOnDamageAbove ?? 0);
    },
  );
  for (const s of broken)
    removeStatus(ctx, unit, s.id, StatusRemoveReason.Damage, s.sourceId);
}

/** 倒地清异常；persistWhenDowned（锢魂）留下。 */
export function clearCombatStatuses(ctx: BattleContext, unit: Unit): void {
  for (const inst of [...unit.statuses]) {
    if (ctx.statusDefs.get(inst.id)?.persistWhenDowned) continue;
    removeStatus(ctx, unit, inst.id, StatusRemoveReason.Downed, inst.sourceId);
  }
}
