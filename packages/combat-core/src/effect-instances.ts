import type { BarrierState, EffectInstance, StatusInstance, Unit } from './types.js';

type EffectOwner = Pick<Unit, 'effectInstances'>;
const empty: readonly never[] = Object.freeze([]);
const statusViews = new WeakMap<readonly EffectInstance[], readonly StatusInstance[]>();
const barrierViews = new WeakMap<readonly EffectInstance[], readonly BarrierState[]>();

/** Structural writes replace the list. Mutable payloads remain shared with the indexed views. */
export function statusesOf(unit: EffectOwner): readonly StatusInstance[];
export function statusesOf(unit: EffectOwner | undefined): readonly StatusInstance[] | undefined;
export function statusesOf(unit: EffectOwner | undefined): readonly StatusInstance[] | undefined {
  if (!unit) return;
  const { effectInstances } = unit;
  if (!effectInstances.length) return empty;
  const existing = statusViews.get(effectInstances);
  if (existing) return existing;
  const statuses: StatusInstance[] = [];
  for (const entry of effectInstances) if ('status' in entry) statuses.push(entry.status);
  statusViews.set(effectInstances, statuses);
  return statuses;
}

export function barriersOf(unit: EffectOwner): readonly BarrierState[];
export function barriersOf(unit: EffectOwner | undefined): readonly BarrierState[] | undefined;
export function barriersOf(unit: EffectOwner | undefined): readonly BarrierState[] | undefined {
  if (!unit) return;
  const { effectInstances } = unit;
  if (!effectInstances.length) return empty;
  const existing = barrierViews.get(effectInstances);
  if (existing) return existing;
  const barriers: BarrierState[] = [];
  for (const entry of effectInstances) {
    if ('barrier' in entry) barriers.push(entry.barrier);
    else if (entry.barriers) barriers.push(...entry.barriers);
  }
  // The incarnation counter retains admission order when a payload moves under a status.
  if (barriers.length > 1) barriers.sort((a, b) => (a.instance ?? 0) - (b.instance ?? 0));
  barrierViews.set(effectInstances, barriers);
  return barriers;
}

function isHolder(status: StatusInstance, barrier: BarrierState): boolean {
  return barrier.linkedStatusId === status.id && barrier.sourceId === status.sourceId;
}

export function appendStatusInstance(unit: EffectOwner, status: StatusInstance): void {
  const linked: BarrierState[] = [];
  const entries = unit.effectInstances.filter(entry => {
    if (!('barrier' in entry) || !isHolder(status, entry.barrier)) return true;
    linked.push(entry.barrier);
    return false;
  });
  entries.push(linked.length ? { status, barriers: linked } : { status });
  unit.effectInstances = entries;
}

/** Drop only the selected statuses. A transfer keeps their old shield payloads at the origin. */
export function removeStatusInstances(unit: EffectOwner, selected: readonly StatusInstance[]): void {
  const removed = new Set(selected);
  unit.effectInstances = unit.effectInstances.flatMap(entry =>
    'status' in entry && removed.has(entry.status) ? (entry.barriers ?? []).map(barrier => ({ barrier })) : [entry]);
}

export function removeBarrierInstances(unit: EffectOwner, selected: readonly BarrierState[]): void {
  if (!selected.length) return;
  const removed = new Set(selected);
  unit.effectInstances = unit.effectInstances.flatMap<EffectInstance>(entry => {
    if ('barrier' in entry) return removed.has(entry.barrier) ? [] : [entry];
    if (!entry.barriers?.some(barrier => removed.has(barrier))) return [entry];
    const barriers = entry.barriers.filter(barrier => !removed.has(barrier));
    return barriers.length ? [{ ...entry, barriers }] : [{ status: entry.status }];
  });
}

export function placeBarrierInstance(unit: EffectOwner, barrier: BarrierState): void {
  const holder = barrier.linkedStatusId && unit.effectInstances.find(entry => 'status' in entry && isHolder(entry.status, barrier));
  const former = unit.effectInstances.find(entry => 'barrier' in entry ? entry.barrier === barrier : entry.barriers?.includes(barrier));
  if (former && (holder ? former === holder : 'barrier' in former)) return;
  if (former) removeBarrierInstances(unit, [barrier]);
  unit.effectInstances = holder && 'status' in holder
    ? unit.effectInstances.map(entry => entry === holder ? { ...holder, barriers: [...holder.barriers ?? [], barrier] } : entry)
    : [...unit.effectInstances, { barrier }];
}
