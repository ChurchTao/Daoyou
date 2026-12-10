import type { BattleContext } from './context.js';
import { DamageKind, EventType, StatusRemoveReason } from './enums.js';
import { atLeast, floorAtLeast } from './math.js';
import { removeStatus } from './status-removal.js';
import { applyStatus } from './status.js';
import type { BarrierState, Unit } from './types.js';
import { isStanding } from './units.js';

export function applyBarrier(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  spec: {
    id: string;
    kind: string;
    name: string;
    amount: number;
    duration: number;
    untilBattleEnd?: boolean;
    stack?: boolean;
    maxAmount?: number;
    decayPerRound?: number;
    breakStatus?: BarrierState['breakStatus'];
    expireSameRound?: boolean;
    linkedStatusId?: string;
    absorbsHealing?: boolean;
    damageKinds?: BarrierState['damageKinds'];
  },
): void {
  if (!isStanding(target)) return;
  const limit = spec.maxAmount === undefined ? Infinity : atLeast(0, Math.floor(spec.maxAmount));
  const amount = Math.min(limit, atLeast(0, Math.floor(spec.amount)));
  const duration = floorAtLeast(1, spec.duration);
  if (amount <= 0) return;
  const existing = target.barriers.find(
    (barrier) => barrier.kind === spec.kind,
  );
  if (existing) {
    const before = existing.current;
    existing.current = Math.min(limit, spec.stack ? existing.current + amount : Math.max(existing.current, amount));
    existing.remainingRounds = duration;
    existing.untilBattleEnd = spec.untilBattleEnd;
    existing.decayPerRound = spec.decayPerRound;
    existing.breakStatus = spec.breakStatus;
    existing.expireSameRound = spec.expireSameRound;
    existing.damageKinds = spec.damageKinds;
    existing.sourceId = source.id;
    existing.appliedRound = ctx.state.round;
    ctx.emit({
      type: EventType.BarrierChanged,
      sourceId: source.id,
      unitId: target.id,
      barrierId: existing.id,
      before,
      after: existing.current,
      reason: 'refreshed',
    });
    return;
  }
  let adjusted = amount;
  for (const status of [...target.statuses]) {
    const reduction = ctx.statusDefs.get(status.id)?.reduceNewBarrier;
    const damageKinds = reduction?.damageKinds;
    if (!reduction || !target.statuses.includes(status) ||
        (reduction.excludeHealingAbsorption && spec.absorbsHealing) ||
        (damageKinds && spec.damageKinds && !spec.damageKinds.some(kind => damageKinds.includes(kind)))) continue;
    const loss = Math.min(adjusted, reduction.cap ?? Infinity, Math.floor(adjusted * reduction.percent / 100));
    if (loss <= 0) continue;
    adjusted -= loss;
    if (reduction.consume) removeStatus(ctx, target, status.id, StatusRemoveReason.Consumed, status.sourceId);
    if (!adjusted) return;
  }
  if (!adjusted) return;
  const instance = target.barrierSequence = (target.barrierSequence ?? 0) + 1;
  target.barriers.push({
    instance,
    ...(spec.damageKinds ? { damageKinds: spec.damageKinds } : {}),
    id: spec.id,
    kind: spec.kind,
    name: spec.name,
    current: adjusted,
    remainingRounds: duration,
    ...(spec.untilBattleEnd ? { untilBattleEnd: true } : {}),
    ...(spec.decayPerRound !== undefined ? { decayPerRound: spec.decayPerRound } : {}),
    sourceId: source.id,
    appliedRound: ctx.state.round,
    ...(spec.breakStatus ? { breakStatus: spec.breakStatus } : {}),
    ...(spec.expireSameRound ? { expireSameRound: true } : {}),
    ...(spec.linkedStatusId ? { linkedStatusId: spec.linkedStatusId } : {}),
    ...(spec.absorbsHealing ? { absorbsHealing: true } : {}),
  });
  ctx.emit({
    type: EventType.BarrierChanged,
    sourceId: source.id,
    unitId: target.id,
    barrierId: spec.id,
    before: 0,
    after: adjusted,
    reason: 'applied',
  });
}

export function absorbBarriers(
  ctx: BattleContext,
  target: Unit,
  amount: number,
  destructionFactor = 1,
  extraDrainBonus = 0,
  attacker?: Unit,
  direct = false,
  kind: DamageKind = DamageKind.Fixed,
): number {
  let remaining = atLeast(0, Math.floor(amount));
  let absorbedPoints = 0;
  const factor = Math.max(1, destructionFactor);
  const ordered = target.barriers
    .filter((barrier) => barrier.current > 0 && !barrier.absorbsHealing &&
      (!barrier.damageKinds || barrier.damageKinds.includes(kind)))
    .sort(
      (a, b) => a.appliedRound - b.appliedRound || a.id.localeCompare(b.id),
    );
  for (const barrier of ordered) {
    if (remaining <= 0) break;
    const before = barrier.current;
    const absorbed = Math.min(before, Math.floor(remaining * factor));
    barrier.current -= absorbed;
    remaining -= absorbed / factor;
    absorbedPoints += absorbed;
    ctx.emit({
      type: EventType.BarrierChanged,
      sourceId: barrier.sourceId,
      unitId: target.id,
      barrierId: barrier.id,
      before,
      after: barrier.current,
      reason: 'absorbed',
    });
  }
  // Extra destruction spends only barrier points. It cannot enlarge the HP
  // remainder when an attack breaks a small shield, including multiple sources.
  let extra = Math.floor(absorbedPoints * (1 + Math.max(0, extraDrainBonus))) - absorbedPoints;
  for (const barrier of ordered) {
    if (extra <= 0) break;
    const before = barrier.current;
    const destroyed = Math.min(before, extra);
    if (destroyed <= 0) continue;
    barrier.current -= destroyed;
    extra -= destroyed;
    ctx.emit({ type: EventType.BarrierChanged, sourceId: barrier.sourceId,
      unitId: target.id, barrierId: barrier.id, before, after: barrier.current, reason: 'absorbed' });
  }
  target.barriers = target.barriers.filter((barrier) => barrier.current > 0);
  for (const barrier of ordered) {
    if (barrier.current > 0) continue;
    removeBarrierGuard(ctx, target, barrier.id);
    if (barrier.linkedStatusId) removeStatus(ctx, target, barrier.linkedStatusId, direct ? StatusRemoveReason.BarrierBroken : StatusRemoveReason.Damage, barrier.sourceId);
    const trigger = barrier.breakStatus;
    if (trigger && attacker && attacker.side !== target.side) {
      applyStatus(ctx, target, trigger.id, trigger.duration, barrier.sourceId, {
        env: { source: target, target, skillLevel: trigger.skillLevel, targets: 1 },
      });
    }
  }
  return Math.max(0, Math.floor(remaining));
}

/** A control barrier receives damage after defences and can be reduced by healing. */
export function absorbControlBarrier(
  ctx: BattleContext, target: Unit, amount: number,
  reason: typeof StatusRemoveReason.BarrierBroken | typeof StatusRemoveReason.BarrierMelted | typeof StatusRemoveReason.Damage,
): number {
  let remaining = amount;
  for (const barrier of target.barriers.filter(candidate => candidate.absorbsHealing)) {
    if (remaining <= 0) break;
    const before = barrier.current;
    const absorbed = Math.min(before, remaining);
    barrier.current -= absorbed;
    remaining -= absorbed;
    ctx.emit({ type: EventType.BarrierChanged, sourceId: barrier.sourceId, unitId: target.id,
      barrierId: barrier.id, before, after: barrier.current, reason: 'absorbed' });
    if (barrier.current > 0) continue;
    target.barriers = target.barriers.filter(candidate => candidate !== barrier);
    if (barrier.linkedStatusId) removeStatus(ctx, target, barrier.linkedStatusId, reason, barrier.sourceId);
  }
  return remaining;
}

export function detachStatusBarrier(ctx: BattleContext, unit: Unit, statusId: string, sourceId: string, statusReason: string): void {
  const reason = statusReason === StatusRemoveReason.Expired ? 'expired'
    : statusReason === StatusRemoveReason.Dispel ? 'dispelled'
      : statusReason === StatusRemoveReason.Downed ? 'downed' : 'consumed';
  for (const barrier of unit.barriers.filter(candidate => candidate.linkedStatusId === statusId && candidate.sourceId === sourceId)) {
    unit.barriers = unit.barriers.filter(candidate => candidate !== barrier);
    ctx.emit({ type: EventType.BarrierChanged, sourceId, unitId: unit.id,
      barrierId: barrier.id, before: barrier.current, after: 0,
      reason });
  }
}

export function tickBarriers(ctx: BattleContext): void {
  for (const unit of ctx.state.units) {
    if (unit.flags.benched) continue;
    for (const barrier of [...unit.barriers]) {
      if (barrier.linkedStatusId) {
        const linked = unit.statuses.find(status => status.id === barrier.linkedStatusId && status.sourceId === barrier.sourceId);
        if (linked) {
          barrier.remainingRounds = Math.max(1, linked.remainingRounds - (ctx.statusDefs.get(linked.id)?.expireSameRound ? 1 : 0));
          continue;
        }
      }
      if (barrier.decayPerRound) {
        const before = barrier.current;
        barrier.current = Math.max(0, Math.floor(before * (1 - barrier.decayPerRound)));
        ctx.emit({ type: EventType.BarrierChanged, sourceId: barrier.sourceId, unitId: unit.id, barrierId: barrier.id, before, after: barrier.current, reason: 'decayed' });
        if (barrier.current <= 0) unit.barriers = unit.barriers.filter(candidate => candidate !== barrier);
      }
      if (barrier.untilBattleEnd || (!barrier.expireSameRound && barrier.appliedRound === ctx.state.round)) continue;
      barrier.remainingRounds -= 1;
      if (barrier.remainingRounds > 0) continue;
      unit.barriers = unit.barriers.filter(
        (candidate) => candidate !== barrier,
      );
      ctx.emit({
        type: EventType.BarrierChanged,
        sourceId: barrier.sourceId,
        unitId: unit.id,
        barrierId: barrier.id,
        before: barrier.current,
        after: 0,
        reason: 'expired',
      });
    }
  }
}

export function clearBarriers(ctx: BattleContext, unit: Unit): void {
  for (const barrier of unit.barriers) {
    ctx.emit({
      type: EventType.BarrierChanged,
      sourceId: barrier.sourceId,
      unitId: unit.id,
      barrierId: barrier.id,
      before: barrier.current,
      after: 0,
      reason: 'downed',
    });
  }
  unit.barriers = [];
}

export function consumeBarrier(ctx: BattleContext, unit: Unit, id: string): void {
  const barrier = unit.barriers.find(b => b.id === id && b.sourceId === unit.id);
  if (!barrier) return;
  unit.barriers = unit.barriers.filter(b => b !== barrier);
  removeBarrierGuard(ctx, unit, id);
  ctx.emit({ type: EventType.BarrierChanged, sourceId: unit.id, unitId: unit.id,
    barrierId: id, before: barrier.current, after: 0, reason: 'consumed' });
  if (barrier.linkedStatusId) removeStatus(ctx, unit, barrier.linkedStatusId, StatusRemoveReason.Consumed, barrier.sourceId);
}

function removeBarrierGuard(ctx: BattleContext, unit: Unit, barrierId: string): void {
  for (const status of unit.statuses) {
    if (ctx.statusDefs.get(status.id)?.physicalGuard?.barrierId === barrierId)
      removeStatus(ctx, unit, status.id, StatusRemoveReason.Consumed, status.sourceId);
  }
}
