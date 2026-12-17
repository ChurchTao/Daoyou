import { appendStatusInstance, removeStatusInstances, statusesOf } from './effect-instances.js';
import { consumeBarrier, detachStatusBarrier } from './barriers.js';
import { MIN_MAX_HP } from './constants.js';
import type { BattleContext } from './context.js';
import { DefeatPolicy, EventType, HookName, HpZeroOutcome, StatusFlag, StatusRemoveReason } from './enums.js';
import { recordHpLoss } from './hp-loss.js';
import type { StatusId, StatusInstance, Unit } from './types.js';
import { passiveIds } from './skills.js';
import { isStanding, recoverableHp } from './units.js';

export function removeStatus(
  ctx: BattleContext,
  unit: Unit,
  statusId: StatusId,
  reason: string,
  sourceId?: string,
  remover?: Unit,
): void {
  const instances = statusesOf(unit).filter(
    (s) => s.id === statusId && (!sourceId || s.sourceId === sourceId),
  );
  for (const instance of instances) removeStatusInstance(ctx, unit, instance, reason, remover);
}

export function removeStatusInstance(
  ctx: BattleContext, unit: Unit, inst: StatusInstance, reason: string, remover?: Unit,
): void {
  if (!statusesOf(unit).includes(inst)) return;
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
  removeStatusInstances(unit, [inst]);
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

export function breakStatusesOnDamage(ctx: BattleContext, unit: Unit, hpDamage = 1): void {
  const broken = statusesOf(unit).filter(
    (s) => {
      const def = ctx.statusDefs.get(s.id);
      return def?.breakOnDamage && hpDamage > (def.breakOnDamageAbove ?? 0);
    },
  );
  for (const s of broken)
    removeStatus(ctx, unit, s.id, StatusRemoveReason.Damage, s.sourceId);
}

export function settleDefeatStatuses(ctx: BattleContext, unit: Unit, outcome: HpZeroOutcome): void {
  for (const inst of [...statusesOf(unit)]) {
    const def = ctx.statusDefs.get(inst.id);
    const remove = outcome === HpZeroOutcome.Downed
      ? def?.defeatPolicy === DefeatPolicy.RemoveOnDowned
      : def?.defeatPolicy !== DefeatPolicy.PersistWhenDead;
    if (!remove) continue;
    const required = def?.transferToOwnerOnDefeat;
    const owner = required && unit.kind === 'pet' && (unit.flags.dead || unit.flags.downed)
      ? ctx.state.units.find(candidate => candidate.id === unit.ownerId && isStanding(candidate)) : undefined;
    const caster = owner && ctx.state.units.find(candidate => candidate.id === inst.sourceId);
    removeStatus(ctx, unit, inst.id, StatusRemoveReason.Downed, inst.sourceId);
    if (!owner || !required || !caster || !passiveIds(caster).includes(required)) continue;
    const kept = statusesOf(owner).find(status => status.id === inst.id && status.sourceId === inst.sourceId);
    if (kept) {
      kept.remainingRounds = Math.max(kept.remainingRounds, inst.remainingRounds);
      kept.stacks = Math.max(kept.stacks, inst.stacks);
    } else appendStatusInstance(owner, inst);
    const status = kept ?? inst;
    ctx.emit({ type: EventType.StatusApplied, unitId: owner.id, statusId: status.id,
      sourceId: status.sourceId, duration: status.remainingRounds, stacks: status.stacks });
  }
}
