import { DEFAULT_DAMAGE_TAKEN, DEFAULT_HIT, MIN_DAMAGE, MIN_HP, MIN_MAX_HP } from "./constants.js"
import { DamageKind, DamageOrigin } from "./enums.js"
import { clamp01, finiteOr, floorAtLeast } from "./math.js"
import { overridesFrom, passiveSkills } from "./skills.js"
import type { Attrs, Command, CombatResourceState, LineupUnit, SkillDef, SkillEffect, SkillId, StatusInstance, Unit, UnitResource } from "./types.js"
import { statusesOf } from './effect-instances.js';
export { appendStatusInstance, barrierRounds, barrierStatusOf, barriersOf, placeBarrierInstance, removeBarrierInstances, removeStatusInstances, statusesOf } from './effect-instances.js';

/** 入场缺省属性。命中默认 100，保证木桩对打不因 0 命中而全空。 */
export const DEFAULT_ATTRS: Attrs = {
  hp: 0,
  maxHp: 0,
  mp: 0,
  maxMp: 0,
  physicalAtk: 0,
  physicalDef: 0,
  magicAtk: 0,
  magicDef: 0,
  healPower: 0,
  speed: 0,
  hit: DEFAULT_HIT,
  dodge: 0,
  critRate: 0,
  spellCritRate: 0,
  physicalFuryRate: 0,
  sealHit: 0,
  sealResist: 0,
  attackCultivate: 0,
  defenseCultivate: 0,
  spellCultivate: 0,
  resistSpellCultivate: 0,
}

export function createUnit(input: LineupUnit, index: number): Unit {
  const hp = Math.max(MIN_HP, Math.floor(finiteOr(input.attrs.hp, MIN_HP)))
  const mp = Math.max(0, Math.floor(finiteOr(input.attrs.mp ?? 0, 0)))
  const attrs: Attrs = {
    ...DEFAULT_ATTRS,
    ...input.attrs,
    hp,
    maxHp: Math.max(MIN_MAX_HP, Math.floor(finiteOr(input.attrs.maxHp ?? hp, hp))),
    mp,
    maxMp: Math.max(0, Math.floor(finiteOr(input.attrs.maxMp ?? mp, mp))),
    critRate: clamp01(input.attrs.critRate ?? 0),
    spellCritRate: clamp01(input.attrs.spellCritRate ?? 0),
    physicalFuryRate: clamp01(input.attrs.physicalFuryRate ?? 0),
  }
  return {
    id: input.id ?? `u${input.side}_${input.slot ?? index}`,
    name: input.name,
    side: input.side,
    kind: input.kind,
    slot: input.slot ?? index,
    level: Math.max(0, Math.floor(finiteOr(input.level ?? 0, 0))),
    ownerId: input.ownerId,
    attrs,
    wound: 0,
    skills: [...(input.skills ?? [])],
    passives: [...(input.passives ?? [])],
    skillLevels: { ...(input.skillLevels ?? {}) },
    skillOverrides: overridesFrom(input.skillOverrides),
    tags: [...(input.tags ?? [])],
    combatFacts: { ...input.combatFacts },
    skillUses: {},
    cooldowns: {},
    resources: normalizeResources(input.resources),
    marks: [],
    effectInstances: [],
    flags: {
      defending: false,
      auto: false,
      downed: false,
      dead: false,
      escaped: false,
      benched: input.benched ?? false,
    },
  }
}

export function restRounds(unit: Unit): number {
  return statusesOf(unit).find(status => status.kind === 'rest')?.remainingRounds ?? 0
}

export function isResting(unit: Unit): boolean {
  return restRounds(unit) > 0
}

export function allowedDuringRest(type: Command['type']): boolean {
  return type === 'defend' || type === 'summon' || type === 'recall'
}

/** 场上可被选中、可出手：未死亡、未倒地、未逃跑、未坐板凳。 */
export function isStanding(unit: Unit): boolean {
  return !unit.flags.dead && !unit.flags.downed && !unit.flags.escaped && !unit.flags.benched
}

export function canCollectCommand(unit: Unit, deferred = false): boolean {
  return isStanding(unit) || (deferred && unit.kind === 'player' && !unit.flags.dead && !unit.flags.escaped && !unit.flags.benched)
}

/** Definitions are immutable for the lifetime of a session. */
export function snapshotUnit(unit: Unit): Unit {
  const snapshot = structuredClone({ ...unit, skillOverrides: {} }) as Unit;
  snapshot.skillOverrides = { ...unit.skillOverrides };
  return snapshot;
}

function normalizeResources(resources: CombatResourceState[] | undefined): UnitResource[] {
  const seen = new Set<string>()
  const result: UnitResource[] = []
  for (const resource of resources ?? []) {
    if (!resource.id || seen.has(resource.id)) continue
    seen.add(resource.id)
    const max = resource.max === null ? null : Math.max(0, Math.floor(finiteOr(resource.max, 0)))
    const current = Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(finiteOr(resource.current, 0))))
    result.push(resource.positions ? { id: resource.id, name: resource.name, max, positions: [...resource.positions] }
      : { id: resource.id, name: resource.name, current, max })
  }
  return result
}

export function resourceOf(unit: Unit, id: string): UnitResource | undefined {
  return unit.resources.find((resource) => resource.id === id)
}

export function resourceBalance(resource: UnitResource | undefined): number {
  return resource?.positions?.length ?? resource?.current ?? 0;
}

export function resourceView(resource: UnitResource): CombatResourceState {
  const { id, name, max, positions } = resource;
  return { id, name, current: resourceBalance(resource), max, ...(positions && { positions: [...positions] }) };
}

export function restoreResourceBalances(unit: Unit): void {
  // Prior snapshots stored both the ordered positions and their count.
  for (const resource of unit.resources) if (resource.positions) delete resource.current;
}

export function recoverableHp(unit: Unit): number {
  return Math.max(MIN_HP, unit.attrs.maxHp - Math.max(0, Math.floor(unit.wound)))
}

export function emptyStatusMods(): Pick<
  StatusInstance,
  "attrMods" | "damageTakenPhysical" | "damageTakenSpell" | "speedMod" | "healTaken" | "healDealt"
> {
  return {
    attrMods: {},
    damageTakenPhysical: DEFAULT_DAMAGE_TAKEN,
    damageTakenSpell: DEFAULT_DAMAGE_TAKEN,
    speedMod: 0,
    healTaken: DEFAULT_DAMAGE_TAKEN,
    healDealt: DEFAULT_DAMAGE_TAKEN,
  }
}

/** 面板 + 状态加减。出手速度、伤害计算都走这里，不要直接读 unit.attrs.speed。 */
export function effectiveAttrs(unit: Unit, statuses = statusesOf(unit)): Attrs {
  const attrs = { ...unit.attrs }
  for (const status of statuses) {
    attrs.speed += status.speedMod
    for (const [key, value] of Object.entries(status.attrMods) as Array<[keyof Attrs, number]>) {
      // Maximum HP is already materialized by applyStatus/removeStatus.
      if (key !== "maxHp") attrs[key] += value
    }
  }
  return attrs
}

export function effectiveSpeed(unit: Unit): number {
  return effectiveAttrs(unit).speed
}

export function damageTakenFactor(unit: Unit, kind: DamageKind): number {
  if (kind === DamageKind.Fixed) return DEFAULT_DAMAGE_TAKEN
  let factor = DEFAULT_DAMAGE_TAKEN
  for (const status of statusesOf(unit)) {
    factor *= kind === DamageKind.Physical ? status.damageTakenPhysical : status.damageTakenSpell
  }
  return factor
}

export type HealingPolicy = Pick<Extract<SkillEffect, { type: 'heal' }>, 'fixedBase' | 'origin'>

// power 是完整技能公式。固定治疗保留常驻加成和受疗，派生治疗不重复吃常驻加成。
export function healingAmounts(skills: ReadonlyMap<SkillId, SkillDef>, source: Unit, target: Unit, power: number,
  policy: HealingPolicy = {}) {
  const dealtAdd = policy.origin === DamageOrigin.HookDerived ? 0
    : passiveSkills(skills, source).reduce((sum, skill) => sum + (skill.innate?.healDealtAdd ?? 0), 0)
  const healBase = floorAtLeast(MIN_DAMAGE, power) * (1 + dealtAdd)
  const factor = healTakenFactor(target) * (policy.fixedBase ? 1 : healDealtFactor(source))
  return { healBase, heal: healBase * factor }
}

export function revivalPower(target: Unit, hp: number, respectHealTaken?: boolean): number {
  return respectHealTaken ? Math.floor(hp) * healTakenFactor(target) : hp
}

export function healTakenFactor(unit: Unit): number {
  let factor = DEFAULT_DAMAGE_TAKEN
  const kinds = new Map<string, number>()
  for (const status of statusesOf(unit)) kinds.set(status.kind, Math.min(kinds.get(status.kind) ?? status.healTaken, status.healTaken))
  for (const value of kinds.values()) factor *= value
  return factor
}

export function healDealtFactor(unit: Unit): number {
  let factor = DEFAULT_DAMAGE_TAKEN
  for (const status of statusesOf(unit)) factor *= status.healDealt
  return factor
}
