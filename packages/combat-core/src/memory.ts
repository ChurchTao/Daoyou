import type { Unit, UnitId } from './types.js';

export type MemoryValueType = 'number' | 'integer' | 'flag';
export type MemoryLifetime = 'battle' | 'action' | number;
type MemoryValue = number | boolean;
type MemoryEntry = { value: MemoryValue; expiresAfterRound?: number };
type Slots = Record<string, MemoryEntry>;
export type BattleMemory = { unit?: Slots; fromSource?: Record<UnitId, Slots> };
const noFacts: Readonly<Record<string, number>> = Object.freeze({});

export function memoryValue(value: number, type: MemoryValueType = 'number'): MemoryValue {
  if (type === 'flag') return value !== 0;
  return type === 'integer' ? Math.trunc(value) : value;
}

export function storeMemory(unit: Unit, key: string, value: MemoryValue,
  round: number, lifetime: Exclude<MemoryLifetime, 'action'>, source?: UnitId): void {
  const memory = unit.memory ??= {};
  let slots: Slots;
  if (source === undefined) slots = memory.unit ??= Object.create(null) as Slots;
  else {
    const sources = memory.fromSource ??= Object.create(null) as Record<UnitId, Slots>;
    if (!Object.hasOwn(sources, source)) {
      Object.defineProperty(sources, source, { value: Object.create(null), enumerable: true, configurable: true });
    }
    slots = sources[source];
  }
  const entry = typeof lifetime === 'number' ? { value, expiresAfterRound: round + lifetime - 1 } : { value };
  if (key === '__proto__') Object.defineProperty(slots, key, { value: entry, enumerable: true, configurable: true });
  else slots[key] = entry;
}

export function readMemory(unit: Unit | undefined, key: string, source?: UnitId): number | undefined {
  const sources = unit?.memory?.fromSource;
  const slots = source === undefined ? unit?.memory?.unit : sources && Object.hasOwn(sources, source) ? sources[source] : undefined;
  if (slots && Object.hasOwn(slots, key)) return Number(slots[key].value);
  if (source === undefined && unit?.combatFacts && Object.hasOwn(unit.combatFacts, key)) return unit.combatFacts[key];
}

export function clearMemory(unit: Unit, key: string, source?: UnitId): void {
  if (source === undefined) delete unit.memory?.unit?.[key];
  else if (unit.memory?.fromSource && Object.hasOwn(unit.memory.fromSource, source)) delete unit.memory.fromSource[source][key];
}

export function snapshotUnitMemory(unit: Unit): Readonly<Record<string, number>> {
  const slots = unit.memory?.unit;
  if (!slots) return unit.combatFacts ? { ...unit.combatFacts } : noFacts;
  const facts = Object.assign(Object.create(null) as Record<string, number>, unit.combatFacts);
  for (const key in slots) if (Object.hasOwn(slots, key)) facts[key] = Number(slots[key].value);
  return facts;
}

/** Slots are replaced on writes, so branching only copies each slot table. */
export function copyMemory(memory: BattleMemory | undefined): BattleMemory | undefined {
  if (!memory) return;
  return {
    ...(memory.unit && { unit: { ...memory.unit } }),
    ...(memory.fromSource && { fromSource: Object.fromEntries(Object.entries(memory.fromSource).map(([id, slots]) => [id, { ...slots }])) }),
  };
}

function hasLiveSlots(slots: Slots, round: number): boolean {
  let hasLive = false;
  for (const key in slots) {
    if (!Object.hasOwn(slots, key)) continue;
    const end = slots[key].expiresAfterRound;
    if (end !== undefined && end < round) delete slots[key];
    else hasLive = true;
  }
  return hasLive;
}

export function expireMemory(unit: Unit, round: number): void {
  const memory = unit.memory;
  if (!memory) return;
  if (memory.unit && !hasLiveSlots(memory.unit, round)) delete memory.unit;
  const sources = memory.fromSource;
  if (sources) {
    let hasLive = false;
    for (const id in sources) {
      if (!Object.hasOwn(sources, id)) continue;
      if (hasLiveSlots(sources[id], round)) hasLive = true;
      else delete sources[id];
    }
    if (!hasLive) delete memory.fromSource;
  }
  // Keep the slot on the unit so expiry doesn't change its shape in hot attribute reads.
  if (!memory.unit && !memory.fromSource) unit.memory = undefined;
}
