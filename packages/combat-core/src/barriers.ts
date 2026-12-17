import { barrierStatusOf, barriersOf, placeBarrierInstance, removeBarrierInstances, statusesOf } from './effect-instances.js';
import type { BattleContext } from './context.js';
import { DamageKind, EventType, StatusRemoveReason } from './enums.js';
import { atLeast, floorAtLeast } from './math.js';
import { removeStatus } from './status-removal.js';
import { applyStatus } from './status.js';
import type { BarrierState, BattleEvent, Unit } from './types.js';
import { isStanding, recoverableHp } from './units.js';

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
    reserveHp?: boolean;
    damageKinds?: BarrierState['damageKinds'];
  },
): boolean {
  if (!isStanding(target)) return false;
  const limit = spec.maxAmount === undefined ? Infinity : atLeast(0, Math.floor(spec.maxAmount));
  const amount = Math.min(limit, atLeast(0, Math.floor(spec.amount)));
  const duration = floorAtLeast(1, spec.duration);
  if (amount <= 0) return false;
  const existing = barriersOf(target).find(barrier => barrier.kind === spec.kind);
  const before = existing?.current ?? 0;
  let current = existing ? Math.min(limit, spec.stack ? before + amount : Math.max(before, amount)) : amount;
  if (spec.reserveHp) {
    if (existing || !spec.linkedStatusId || !spec.absorbsHealing) return false;
    current = Math.min(current, target.attrs.hp - 1);
    if (current <= 0) return false;
    target.attrs.hp -= current;
  }
  if (!existing && !spec.reserveHp) for (const status of [...statusesOf(target)]) {
    const reduction = ctx.statusDefs.get(status.id)?.reduceNewBarrier;
    const damageKinds = reduction?.damageKinds;
    if (!reduction || !statusesOf(target).includes(status) ||
        (reduction.excludeHealingAbsorption && spec.absorbsHealing) ||
        (damageKinds && spec.damageKinds && !spec.damageKinds.some(kind => damageKinds.includes(kind)))) continue;
    const loss = Math.min(current, reduction.cap ?? Infinity, Math.floor(current * reduction.percent / 100));
    if (loss <= 0) continue;
    current -= loss;
    if (reduction.consume) removeStatus(ctx, target, status.id, StatusRemoveReason.Consumed, status.sourceId);
    if (!current) return false;
  }
  if (!existing && !current) return false;
  const balance = { current, remainingRounds: duration };
  const attribution = { sourceId: source.id, appliedRound: ctx.state.round };
  const { untilBattleEnd, decayPerRound, breakStatus, expireSameRound, damageKinds } = spec;
  const barrier = existing ? Object.assign(existing, balance, {
    untilBattleEnd, decayPerRound, breakStatus, expireSameRound, damageKinds,
  }, attribution) : {
    instance: target.barrierSequence = (target.barrierSequence ?? 0) + 1,
    ...(damageKinds ? { damageKinds } : {}),
    id: spec.id,
    kind: spec.kind,
    name: spec.name,
    ...balance,
    ...(untilBattleEnd ? { untilBattleEnd: true } : {}),
    ...(decayPerRound !== undefined ? { decayPerRound } : {}),
    ...attribution,
    ...(breakStatus ? { breakStatus } : {}),
    ...(expireSameRound ? { expireSameRound: true } : {}),
    ...(spec.linkedStatusId ? { linkedStatusId: spec.linkedStatusId } : {}),
    ...(spec.reserveHp ? { reserveHp: true } : {}),
    ...(spec.absorbsHealing ? { absorbsHealing: true } : {}),
  };
  placeBarrierInstance(target, barrier);
  reportBarrierChange(ctx, target, barrier, existing ? 'refreshed' : 'applied', before, current);
  return true;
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
  const ordered = barriersOf(target)
    .filter((barrier) => barrier.current > 0 && !barrier.absorbsHealing &&
      (!barrier.damageKinds || barrier.damageKinds.includes(kind)))
    .sort(
      (a, b) => a.appliedRound - b.appliedRound || a.id.localeCompare(b.id),
    );
  for (const barrier of ordered) {
    if (remaining <= 0) break;
    const absorbed = debitBarrier(ctx, target, barrier, Math.floor(remaining * factor));
    remaining -= absorbed / factor;
    absorbedPoints += absorbed;
  }
  // Extra destruction spends only barrier points. It cannot enlarge the HP
  // remainder when an attack breaks a small shield, including multiple sources.
  let extra = Math.floor(absorbedPoints * (1 + Math.max(0, extraDrainBonus))) - absorbedPoints;
  for (const barrier of ordered) {
    if (extra <= 0) break;
    if (barrier.current > 0) extra -= debitBarrier(ctx, target, barrier, extra);
  }
  const broken = ordered.filter(barrier => barrier.current <= 0).map(barrier => ({
    barrier, linkedStatusId: barrierStatusOf(target, barrier)?.id ?? barrier.linkedStatusId,
  }));
  detachBarriers(ctx, target, barriersOf(target).filter(barrier => !(barrier.current > 0)));
  const reason = direct ? StatusRemoveReason.BarrierBroken : StatusRemoveReason.Damage;
  for (const { barrier, linkedStatusId } of broken)
    finishBrokenBarrier(ctx, target, barrier, reason, linkedStatusId, attacker);
  return Math.max(0, Math.floor(remaining));
}

/** A control barrier receives damage after defences and can be reduced by healing. */
export function absorbControlBarrier(
  ctx: BattleContext, target: Unit, amount: number,
  reason: typeof StatusRemoveReason.BarrierBroken | typeof StatusRemoveReason.BarrierMelted | typeof StatusRemoveReason.Damage,
  options: { broken?: string[]; redirected?: boolean } = {},
): number {
  let remaining = amount;
  let released = 0;
  for (const barrier of barriersOf(target).filter(candidate => candidate.absorbsHealing)) {
    if (remaining <= 0) break;
    // Damage shares bypass external control shields, but reserved HP belongs to the recipient.
    if (options.redirected && !barrier.reserveHp) continue;
    const thawing = barrier.reserveHp && reason === StatusRemoveReason.BarrierMelted;
    const budget = thawing ? Math.min(remaining, recoverableHp(target) - target.attrs.hp - released) : remaining;
    if (budget <= 0) continue;
    const spent = debitBarrier(ctx, target, barrier, budget);
    remaining -= spent;
    // Reserved HP thaws into the same healing budget. Ordinary barriers consume it.
    if (thawing) released += spent;
    if (barrier.current > 0) continue;
    const linkedStatusId = barrierStatusOf(target, barrier)?.id ?? barrier.linkedStatusId;
    if (linkedStatusId) options.broken?.push(linkedStatusId);
    detachBarriers(ctx, target, [barrier]);
    finishBrokenBarrier(ctx, target, barrier, reason, linkedStatusId);
  }
  return remaining + released;
}

function debitBarrier(ctx: BattleContext, target: Unit, barrier: BarrierState, amount: number): number {
  const before = barrier.current;
  const spent = Math.min(before, amount);
  barrier.current -= spent;
  reportBarrierChange(ctx, target, barrier, 'absorbed', before, barrier.current);
  return spent;
}

type BarrierChangeReason = Extract<BattleEvent, { type: typeof EventType.BarrierChanged }>['reason'];

function reportBarrierChange(ctx: BattleContext, unit: Unit, barrier: BarrierState, reason: BarrierChangeReason,
  before: number, after: number): void {
  ctx.emit({ type: EventType.BarrierChanged, sourceId: barrier.sourceId, unitId: unit.id,
    barrierId: barrier.id, before, after, reason });
}

/** Detach the whole selection before any linked removal can trigger another effect. */
function detachBarriers(ctx: BattleContext, unit: Unit, removed: readonly BarrierState[], reason?: BarrierChangeReason): void {
  if (!removed.length) return;
  removeBarrierInstances(unit, removed);
  if (reason) for (const barrier of removed) reportBarrierChange(ctx, unit, barrier, reason, barrier.current, 0);
}

function finishBrokenBarrier(ctx: BattleContext, unit: Unit, barrier: BarrierState, reason: StatusRemoveReason,
  linkedStatusId?: string, attacker?: Unit): void {
  if (!barrier.absorbsHealing) removeBarrierGuard(ctx, unit, barrier.id);
  if (linkedStatusId) removeStatus(ctx, unit, linkedStatusId, reason, barrier.sourceId);
  const trigger = barrier.breakStatus;
  if (trigger && attacker && attacker.side !== unit.side) {
    applyStatus(ctx, unit, trigger.id, trigger.duration, barrier.sourceId, {
      env: { source: unit, target: unit, skillLevel: trigger.skillLevel, targets: 1 },
    });
  }
}

/** After status removal, only external control layers follow the seal, never the owner's reserved HP. */
export function transferControlBarriers(ctx: BattleContext, from: Unit, to: Unit, statusId: string, sourceId: string): void {
  const linked = barriersOf(from).filter(barrier => barrier.absorbsHealing && !barrier.reserveHp &&
    barrier.linkedStatusId === statusId && barrier.sourceId === sourceId);
  detachBarriers(ctx, from, linked, 'consumed');
  for (const barrier of linked) {
    barrier.instance = to.barrierSequence = (to.barrierSequence ?? 0) + 1;
    placeBarrierInstance(to, barrier);
    reportBarrierChange(ctx, to, barrier, 'applied', 0, barrier.current);
  }
}

export function detachStatusBarrier(ctx: BattleContext, unit: Unit, statusId: string, sourceId: string, statusReason: string): void {
  const reason = statusReason === StatusRemoveReason.Expired ? 'expired'
    : statusReason === StatusRemoveReason.Dispel ? 'dispelled'
      : statusReason === StatusRemoveReason.Downed ? 'downed' : 'consumed';
  const linked = barriersOf(unit).filter(barrier => barrier.linkedStatusId === statusId && barrier.sourceId === sourceId);
  for (const barrier of linked) {
    if (barrier.reserveHp && reason !== 'downed' && isStanding(unit))
      unit.attrs.hp = Math.min(recoverableHp(unit), unit.attrs.hp + barrier.current);
  }
  detachBarriers(ctx, unit, linked, reason);
}

export function tickBarriers(ctx: BattleContext): void {
  for (const unit of ctx.state.units) {
    if (unit.flags.benched) continue;
    for (const barrier of [...barriersOf(unit)]) {
      if (barrierStatusOf(unit, barrier)) continue;
      if (barrier.decayPerRound) {
        const before = barrier.current;
        barrier.current = Math.max(0, Math.floor(before * (1 - barrier.decayPerRound)));
        reportBarrierChange(ctx, unit, barrier, 'decayed', before, barrier.current);
        if (barrier.current <= 0) detachBarriers(ctx, unit, [barrier]);
      }
      if (barrier.untilBattleEnd || (!barrier.expireSameRound && barrier.appliedRound === ctx.state.round)) continue;
      barrier.remainingRounds = (barrier.remainingRounds ?? 1) - 1;
      if (barrier.remainingRounds > 0) continue;
      detachBarriers(ctx, unit, [barrier], 'expired');
    }
  }
}

export function clearBarriers(ctx: BattleContext, unit: Unit): void {
  // 倒地保留的状态仍拥有其附属屏障（如冰封的冰层）。独立护盾照常清除。
  const barriers = barriersOf(unit);
  detachBarriers(ctx, unit, unit.flags.downed ? barriers.filter(b => !barrierStatusOf(unit, b)) : barriers, 'downed');
}

export function consumeBarrier(ctx: BattleContext, unit: Unit, selected: string | BarrierState): boolean {
  const barrier = barriersOf(unit).find(candidate => candidate.sourceId === unit.id &&
    (typeof selected === 'string' ? candidate.id === selected : candidate === selected && candidate.current > 0));
  if (!barrier) return false;
  const linkedStatusId = barrierStatusOf(unit, barrier)?.id ?? barrier.linkedStatusId;
  detachBarriers(ctx, unit, [barrier]);
  removeBarrierGuard(ctx, unit, barrier.id);
  reportBarrierChange(ctx, unit, barrier, 'consumed', barrier.current, 0);
  if (linkedStatusId) removeStatus(ctx, unit, linkedStatusId, StatusRemoveReason.Consumed, barrier.sourceId);
  return true;
}

function removeBarrierGuard(ctx: BattleContext, unit: Unit, barrierId: string): void {
  for (const status of statusesOf(unit)) {
    if (ctx.statusDefs.get(status.id)?.physicalGuard?.barrierId === barrierId)
      removeStatus(ctx, unit, status.id, StatusRemoveReason.Consumed, status.sourceId);
  }
}
