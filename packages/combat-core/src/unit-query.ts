import { statusesOf } from './effect-instances.js';
import { oppositeSide } from './enums.js';
import type { BattleState, SkillDef, StatusDef, Unit, UnitId } from './types.js';
import type { Side } from './enums.js';
import { healTakenFactor, isStanding, recoverableHp } from './units.js';
import { passiveIds, passiveSkills, skillOf } from './skills.js';

type VisibilityContext = {
  skills: ReadonlyMap<string, SkillDef>;
  statusDefs: ReadonlyMap<string, StatusDef>;
};

function sourceRevealsStealth(ctx: VisibilityContext, source: Unit): boolean {
  return statusesOf(source).some(status => ctx.statusDefs.get(status.id)?.revealStealth) ||
    passiveIds(source).some(id => skillOf(ctx.skills, source, id)?.innate?.revealStealth);
}

/** 看破不会移除隐身，增伤等表达式仍可读取状态本身。 */
export function isStealthed(target: Unit | undefined, statusDefs?: VisibilityContext['statusDefs']): boolean {
  return !!target && statusesOf(target).some(status => statusDefs?.get(status.id)?.untargetable);
}

/** 仅用于实际行动和即时查询，指令预选允许点选隐身单位。 */
export function isHiddenFrom(ctx: VisibilityContext, source: Unit, target: Unit): boolean {
  return isStealthed(target, ctx.statusDefs) && !sourceRevealsStealth(ctx, source);
}

export function canForceAttackTarget(ctx: VisibilityContext, source: Unit, target: Unit): boolean {
  return target.id !== source.id && isStanding(target) && !isHiddenFrom(ctx, source, target);
}

/** Ordinary standing ally pool, before skill-specific restrictions. */
export function selectableAllyTargets(
  source: Unit,
  units: readonly Unit[],
  skills: ReadonlyMap<string, SkillDef> = new Map(),
  statusDefs: ReadonlyMap<string, StatusDef> = new Map(),
): Unit[] {
  return units.filter(target => target.side === source.side && isStanding(target) && !target.flags.capturedBy &&
    !isHiddenFrom({ skills, statusDefs }, source, target))
    .sort((a, b) => a.slot - b.slot);
}

/** Ordinary ally-target legality plus a positive, recoverable HP deficit. */
export function injuredAllyTargets(
  source: Unit,
  units: readonly Unit[],
  skills: ReadonlyMap<string, SkillDef> = new Map(),
  statusDefs: ReadonlyMap<string, StatusDef> = new Map(),
): Unit[] {
  return selectableAllyTargets(source, units, skills, statusDefs).filter(target => isInjuredAlly(source, target, skills));
}

/** Visibility belongs to the caller's selection phase, not to the injury check. */
export function isInjuredAlly(source: Unit, target: Unit, skills: ReadonlyMap<string, SkillDef>): boolean {
  return target.side === source.side && isStanding(target) && target.attrs.hp < recoverableHp(target) && acceptsHpRecovery(target, skills);
}

export function acceptsHpRecovery(target: Unit, skills: ReadonlyMap<string, SkillDef>): boolean {
  return healTakenFactor(target) > 0 && !passiveSkills(skills, target).some(passive => passive.innate?.rejectHpRecovery);
}

export function unitById(state: BattleState, id: UnitId): Unit {
  const unit = state.units.find((u) => u.id === id);
  if (!unit) throw new Error(`unknown unit: ${id}`);
  return unit;
}

export function tryUnit(state: BattleState, id: UnitId): Unit | undefined {
  return state.units.find((u) => u.id === id);
}

export function standingUnits(state: Pick<BattleState, 'units'>, side?: Side): Unit[] {
  return state.units.filter(
    (u) => isStanding(u) && (side === undefined || u.side === side),
  );
}

export function enemiesOf(state: Pick<BattleState, 'units'>, unit: Unit): Unit[] {
  return standingUnits(state, oppositeSide(unit.side)).sort(
    (a, b) => a.slot - b.slot,
  );
}

export function alliesOf(state: Pick<BattleState, 'units'>, unit: Unit): Unit[] {
  return standingUnits(state, unit.side).sort((a, b) => a.slot - b.slot);
}

export function firstEnemy(state: BattleState, unit: Unit): Unit | undefined {
  return enemiesOf(state, unit)[0];
}

/** 场上没有可站立单位即为灭队（倒地、死亡、逃跑、未召唤的板凳宠都不算）。 */
export function teamWiped(state: BattleState, side: Side): boolean {
  return standingUnits(state, side).length === 0;
}

export function teamFled(state: BattleState, side: Side): boolean {
  const members = state.units.filter((u) => u.side === side);
  return (
    members.length > 0 &&
    members.every((u) => u.flags.escaped || u.flags.dead || u.flags.downed) &&
    members.some((u) => u.flags.escaped)
  );
}
