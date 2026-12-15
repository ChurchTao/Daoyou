import { statusesOf } from './effect-instances.js';
/**
 * 技能数值表达式。只认 ATTR_NAMES 与 ExprVar/ExprFn，不要 eval。
 * 例：floor(skillLevel / 25) + 1、maxHp * 0.1。
 */
import { ATTR_NAMES } from "./constants.js"
import { actionDefeatIds, hasActionDefeat } from './context.js';
import { ExprFn, ExprVar, FormulaFamily, UnitKind } from "./enums.js"
import type { EffectWhen, Expr, ExprEnv, SkillDef, SkillEffect, StrikeEffect, SpellStrikeOverrides, Unit } from "./types.js"
import { damageTakenFactor, effectiveAttrs, isStanding, resourceBalance, resourceOf } from './units.js'
import { injuredAllyTargets } from './unit-query.js'
import { passiveIds, borrowedPassiveIds, hasBorrowedPassive, knowsSkill, skillOf } from './skills.js'
import { readMemory } from './memory.js';
import { findStatus, matchesStatus } from './status-selection.js';

type Expression = (env: ExprEnv) => number;

const resultReaders = {
  strike: {
    [ExprVar.StrikeBrokeControlBarrier]: env => Number(!!env.strike?.targetDamage?.brokeControlBarrier),
    [ExprVar.StrikeDamage]: env => env.strike?.targetDamage?.amount ?? 0,
    [ExprVar.StrikeSegment]: env => env.strike?.segment ?? 0,
    [ExprVar.StrikeDispelCount]: env => env.strike?.dispelledBeforeImpact ?? 0,
    [ExprVar.StrikeDispelLimit]: env => env.strike?.impactDispelLimit ?? 0,
    [ExprVar.StrikeOverkill]: env => env.strike?.targetDamage?.overkill ?? 0,
    [ExprVar.StrikeDefeated]: env => Number(Boolean(env.strike?.targetDamage?.defeated)),
  },
  contact: {
    [ExprVar.StrikeCrit]: env => Number(Boolean(env.strikeCrit)),
    [ExprVar.UnprotectedDamage]: env => env.unprotectedDamage ?? 0,
  },
  damage: { [ExprVar.HpDamage]: env => (env.strike ? env.strike.targetDamage?.hpDamage : env.hpDamage) ?? 0 },
  hits: { [ExprVar.ResolvedHits]: env => env.resolvedHits ?? 0 },
  attack: {
    [ExprVar.AttackHitCount]: env => env.attackOutcome?.hitCount ?? 0,
    [ExprVar.AttackDefeatCount]: env => env.attackOutcome?.defeatCount ?? 0,
    [ExprVar.AttackPrimaryHit]: env => Number(Boolean(env.attackOutcome?.primaryHit)),
    [ExprVar.AttackPrimaryDefeated]: env => Number(Boolean(env.attackOutcome?.primaryDefeated)),
    [ExprVar.AttackPrimaryHpDamage]: env => env.attackOutcome?.primaryHpDamage ?? 0,
  },
  action: {
    [ExprVar.PhysicalStrikeAttempts]: env => env.physicalStrikeAttempts ?? 0,
    [ExprVar.DirectPhysicalDefeatCount]: env => env.actionDefeats ? actionDefeatIds(env.actionDefeats, 'directPhysical').length : 0,
    [ExprVar.DirectPhysicalDefeatedTarget]: env => Number(!!env.target && hasActionDefeat(env.actionDefeats, 'directPhysical', env.target.id)),
  },
  statusChanges: {
    [ExprVar.ChangedStatusCount]: env => env.changedStatuses?.count ?? 0,
    [ExprVar.TargetChangedStatusCount]: env => env.target ? env.changedStatuses?.byTarget?.get(env.target.id) ?? 0 : 0,
    [ExprVar.ChangedOrdinarySealCount]: env => env.changedStatuses?.ordinarySealCount ?? 0,
    [ExprVar.ChangedCurrentRoundSealCount]: env => env.changedStatuses?.currentRoundSealCount ?? 0,
  },
  statusDuration: { statusDuration: env => env.statusDuration ?? 0 },
  heal: { heal: env => env.heal ?? 0 },
  healing: {
    [ExprVar.RestoredCount]: env => env.healingOutcome?.restoredCount ?? 0,
    [ExprVar.RestoredPlayerCount]: env => env.healingOutcome?.restoredPlayerCount ?? 0,
  },
  overflow: { [ExprVar.ResourceOverflow]: env => env.resourceOverflow ?? 0 },
  nativeSpell: {
    [ExprVar.NativeDefeatCount]: env => env.nativeSpell?.defeatedIds?.length ?? 0,
    [ExprVar.NativePrimaryDefeated]: env => Number(Boolean(env.primaryTargetId && env.nativeSpell?.defeatedIds?.includes(env.primaryTargetId))),
    [ExprVar.NativeSpellHits]: env => env.target ? env.nativeSpell?.impacts[env.target.id]?.spellHits ?? 0 : 0,
    [ExprVar.NativeImpactDamage]: env => env.target ? env.nativeSpell?.impacts[env.target.id]?.amount ?? 0 : 0,
  },
} satisfies Record<string, Record<string, Expression>>;

const resultSlots = {
  afterStrike: ['strike', 'damage'], afterHits: ['hits'], afterAttack: ['attack'], afterAttempt: ['attack'],
  continueAfterStrike: ['strike', 'damage'],
  afterChanged: ['statusChanges'], afterStatusGroup: ['statusChanges'], afterHealing: ['healing'], afterHealed: ['heal'],
  afterApplied: ['statusDuration'], afterOwnerDamaged: ['damage'], resourceGainReactions: ['overflow'],
  resolutionEffects: ['nativeSpell'],
  'hook:afterStrike': ['contact', 'damage'], 'hook:afterHit': ['contact', 'damage'], 'hook:afterAction': ['action', 'damage'],
  'hook:afterDamage': ['damage'], 'hook:onBeHit': ['damage'], 'hook:onHpDamage': ['damage'],
  'hook:onStatusResolved': ['statusDuration'], 'hook:afterHeal': ['heal'], 'hook:onHealCalc': ['heal'],
} satisfies Record<string, (keyof typeof resultReaders)[]>;

const readers = new Map<string, Expression>(Object.values(resultReaders).flatMap(group => Object.entries(group)));
const fieldsAtSlot = new Map(Object.entries(resultSlots).map(([slot, groups]) =>
  [slot, Object.freeze(groups.flatMap(group => Object.keys(resultReaders[group])))]));

export const requiresResultPhase = (name: string): boolean => readers.has(name);
export const resultFieldsAt = (slot: string, hook = false): readonly string[] => fieldsAtSlot.get(hook ? `hook:${slot}` : slot) ?? [];

const expressions = new Map<string, { evaluate: Expression; references: readonly string[] }>();

function compile(expr: string) {
  const cached = expressions.get(expr);
  if (cached) return cached;
  const parser = new Parser(tokenize(expr));
  const resolve = parser.parseExpr();
  parser.expectEnd();
  const compiled = {
    references: Object.freeze([...parser.references]),
    evaluate(env: ExprEnv) {
      const value = resolve(env);
      return Number.isFinite(value) ? value : 0;
    },
  };
  if (expressions.size >= 8192) expressions.delete(expressions.keys().next().value!);
  expressions.set(expr, compiled);
  return compiled;
}

export function expressionReferences(expr: string): readonly string[] {
  return compile(expr).references;
}

export function evalExpr(expr: Expr | undefined, env: ExprEnv): number {
  return typeof expr === 'string' ? compile(expr).evaluate(env) : expr ?? 0;
}

export function skillLevelOf(unit: Unit, skillId: string): number {
  return unit.skillLevels[skillId] ?? unit.level
}

export function healingBase(effect: Extract<SkillEffect, { type: 'heal' }>, env: ExprEnv) {
  return effect.basePower === undefined ? env.healBase : evalExpr(effect.basePower, env);
}

export function sampleCountParameters(effect: Extract<SkillEffect, { type: 'sampleCount' }>, env: ExprEnv) {
  return {
    total: Math.max(0, Math.min(20, Math.floor(evalExpr(effect.trials, env)))),
    chance: Math.max(0, Math.min(1, evalExpr(effect.chance, env))),
  }
}

export function sampleCountEnv(effect: Extract<SkillEffect, { type: 'sampleCount' }>, env: ExprEnv,
  count: number, total: number): ExprEnv {
  const sample = { count, total };
  const values = captureExprValues(effect.snapshots, { ...env, sample });
  return { ...env, sample: { ...sample, values } };
}

export function captureExprValues(expressions: Record<string, Expr> | undefined, env: ExprEnv) {
  return expressions && Object.fromEntries(Object.entries(expressions).map(([name, expression]) => [name, evalExpr(expression, env)]));
}

export function captureTargetGroup(effect: Extract<SkillEffect, { type: 'withTargets' }>, env: ExprEnv, recipients: Unit[]): ExprEnv {
  const group = { ...env, target: recipients[0] ?? env.target, targets: recipients.length, targetGroupIds: recipients.map(target => target.id) };
  const targetGroupValues = effect.snapshots ? { ...env.targetGroupValues, ...captureExprValues(effect.snapshots, group) } : env.targetGroupValues;
  const targetGroupMemberValues = effect.memberSnapshots ? new Map(recipients.map(target => [
    target.id, { ...env.targetGroupMemberValues?.get(target.id), ...captureExprValues(effect.memberSnapshots, { ...group, target, targetGroupValues }) },
  ])) : env.targetGroupMemberValues;
  return { ...group, targetGroupValues, targetGroupMemberValues };
}

export function resolveSpellStrike(effect: Extract<SkillEffect, { type: 'strike', kind: 'spell' }>, env: ExprEnv,
  matches?: (when: EffectWhen) => boolean) {
  const profile: Omit<SpellStrikeOverrides, 'coeff'> & { coeff?: typeof effect.coeff } = {
    coeff: effect.coeff, power: effect.power, resultFactor: effect.resultFactor, defenseIgnore: effect.defenseIgnore,
    resultPercent: effect.resultPercent, magicAttackAdd: effect.magicAttackAdd, critChanceAdd: effect.critChanceAdd,
    postSplashPower: effect.postSplashPower,
  };
  for (const { expression, when, resultFactorMultiplier, ...override } of effect.strikeOverrides ?? []) {
    if ((when && !matches?.(when)) || (expression !== undefined && !evalExpr(expression, env))) continue;
    Object.assign(profile, override);
    if (resultFactorMultiplier !== undefined)
      profile.resultFactor = evalExpr(profile.resultFactor ?? 1, env) * evalExpr(resultFactorMultiplier, env);
  }
  return profile;
}

export function strikeFormula(effect: StrikeEffect, skill: Pick<SkillDef, 'formula'>) {
  const formula = effect.kind === 'physical' ? skill.formula : undefined;
  const percentageDamage = effect.kind === 'fixed'
    ? effect.targetHpFraction ? true : effect.percentageDamage
    : undefined;
  return { family: formula ?? effect.kind, formula, percentageDamage };
}

/** A coefficient list repeats its final value for any remaining segments. */
export function strikeCoefficient(coeff: Expr | number[] | undefined, segment: number, env: ExprEnv): number {
  return Array.isArray(coeff) ? coeff[segment] ?? coeff.at(-1) ?? 1 : evalExpr(coeff ?? 1, env);
}

/** 结算和自动估分共用。人物普通物理的段倍率与分伤进入技能系数，状态结果倍率单独保留。 */
export function strikeFactors(
  source: Unit, family: FormulaFamily, coeff: number, attackFactor: number | undefined,
  segmentFactor: number, targetFactor: number, resultFactor: number,
) {
  if (source.kind === UnitKind.Player && family === FormulaFamily.Physical) {
    return { coeff: coeff * (attackFactor ?? 1) * segmentFactor * targetFactor, resultFactor, attackFactor: undefined };
  }
  return { coeff, resultFactor: segmentFactor * resultFactor * targetFactor, attackFactor };
}

/** Shared by fixed damage settlement and read-only evaluation. */
export function fixedHitPower(
  effect: Extract<SkillEffect, { type: 'strike', kind: 'fixed' }>,
  env: ExprEnv,
): number {
  const fraction = effect.targetHpFraction;
  if (!fraction) return evalExpr(effect.power, env);
  if (!env.target) return 0;
  const hp = fraction.basis === 'max' ? env.target.attrs.maxHp : env.target.attrs.hp;
  const cap = fraction.cap === undefined ? Infinity : evalExpr(fraction.cap, env);
  return Math.max(0, Math.floor(Math.min(hp * fraction.ratio, cap)));
}

const attributeNames: ReadonlySet<string> = new Set(ATTR_NAMES);

function unitValue(unit: Unit, name: string): number {
  if (name === 'level') return unit.level;
  if (name === 'wound') return unit.wound;
  return attributeNames.has(name) ? unit.attrs[name as keyof Unit['attrs']] : 0;
}

type Tok =
  | { kind: "num"; value: number }
  | { kind: "id"; value: string }
  | { kind: "op"; value: string }

function tokenize(input: string): Tok[] {
  const src = input.replace(/\s+/g, "")
  const tokens: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c >= "0" && c <= "9") {
      let j = i
      while (j < src.length && ((src[j] >= "0" && src[j] <= "9") || src[j] === ".")) j++
      tokens.push({ kind: "num", value: Number(src.slice(i, j)) })
      i = j
      continue
    }
    if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_") {
      let j = i
      while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++
      tokens.push({ kind: "id", value: src.slice(i, j) })
      i = j
      continue
    }
    if (src.startsWith(">=", i) || src.startsWith("<=", i) || src.startsWith("==", i)) {
      tokens.push({ kind: "op", value: src.slice(i, i + 2) })
      i += 2
      continue
    }
    if ("+-*/(),><".includes(c)) {
      tokens.push({ kind: "op", value: c })
      i++
      continue
    }
    throw new Error(`bad expr token "${c}" in "${input}"`)
  }
  return tokens
}

class Parser {
  private i = 0;
  readonly references = new Set<string>();

  constructor(private readonly tokens: Tok[]) {}

  parseExpr(): Expression {
    const left = this.parseAdd();
    const op = this.op();
    if (op !== '>' && op !== '<' && op !== '>=' && op !== '<=' && op !== '==') return left;
    this.bumpOp();
    const right = this.parseAdd();
    switch (op) {
      case '>': return env => Number(left(env) > right(env));
      case '<': return env => Number(left(env) < right(env));
      case '>=': return env => Number(left(env) >= right(env));
      case '<=': return env => Number(left(env) <= right(env));
      case '==': return env => Number(left(env) === right(env));
    }
  }

  expectEnd(): void {
    if (this.i < this.tokens.length) throw new Error('unexpected trailing tokens in expr');
  }

  private parseAdd(): Expression {
    let result = this.parseMul();
    while (this.op() === '+' || this.op() === '-') {
      const op = this.bumpOp();
      const left = result;
      const right = this.parseMul();
      result = op === '+' ? env => left(env) + right(env) : env => left(env) - right(env);
    }
    return result;
  }

  private parseMul(): Expression {
    let result = this.parseUnary();
    while (this.op() === '*' || this.op() === '/') {
      const op = this.bumpOp();
      const left = result;
      const right = this.parseUnary();
      result = op === '*' ? env => left(env) * right(env) : env => {
        const numerator = left(env);
        const denominator = right(env);
        return denominator === 0 ? 0 : numerator / denominator;
      };
    }
    return result;
  }

  private parseUnary(): Expression {
    if (this.op() === '-') {
      this.bumpOp();
      const operand = this.parseUnary();
      return env => -operand(env);
    }
    if (this.op() === '+') {
      this.bumpOp();
      return this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expression {
    const tok = this.peek();
    if (!tok) throw new Error('unexpected end of expr');
    if (tok.kind === 'num') {
      this.i++;
      return () => tok.value;
    }
    if (tok.kind === 'id') {
      this.i++;
      if (this.op() === '(') return this.callFn(tok.value);
      this.references.add(tok.value);
      return readers.get(tok.value) ?? (env => lookup(tok.value, env));
    }
    if (tok.kind === 'op' && tok.value === '(') {
      this.i++;
      const inner = this.parseExpr();
      if (this.op() !== ')') throw new Error('missing )');
      this.i++;
      return inner;
    }
    throw new Error(`unexpected token ${JSON.stringify(tok)}`);
  }

  private callFn(name: string): Expression {
    this.i++;
    const args: Expression[] = [];
    if (this.op() !== ')') {
      args.push(this.parseExpr());
      while (this.op() === ',') {
        this.i++;
        args.push(this.parseExpr());
      }
    }
    if (this.op() !== ')') throw new Error(`missing ) after ${name}`);
    this.i++;
    switch (name) {
      case ExprFn.Ceil: return env => Math.ceil(args[0]?.(env) ?? 0);
      case ExprFn.Floor: return env => Math.floor(args[0]?.(env) ?? 0);
      case ExprFn.Min: return env => Math.min(...args.map(arg => arg(env)));
      case ExprFn.Max: return env => Math.max(...args.map(arg => arg(env)));
      case ExprFn.If: return env => ((args[0]?.(env) ?? 0) !== 0 ? args[1]?.(env) : args[2]?.(env)) ?? 0;
      default: throw new Error(`unknown function ${name}`);
    }
  }

  private peek(): Tok | undefined {
    return this.tokens[this.i]
  }

  private op(): string | undefined {
    const tok = this.peek()
    return tok?.kind === "op" ? tok.value : undefined
  }

  private bumpOp(): string {
    const tok = this.peek()
    if (!tok || tok.kind !== "op") throw new Error("expected operator")
    this.i++
    return tok.value
  }
}

function lookup(name: string, env: ExprEnv): number {
  if (name === ExprVar.SkippingAction) return Number(Boolean(env.source.flags.skipNextAction));
  if (name.startsWith('borrowedPassiveCount.')) {
    const id = name.slice('borrowedPassiveCount.'.length);
    const skill = env.skills && skillOf(env.skills, env.source, id);
    return borrowedPassiveIds(env.source, skill?.passiveBorrowing).length;
  }
  if (name.startsWith('borrowedPassive.')) {
    const [key, ...candidate] = name.slice('borrowedPassive.'.length).split('.');
    return Number(hasBorrowedPassive(env.source, key, candidate.join('.')));
  }
  if (name === 'actionTargetCount') return env.actionTargetIds?.length ?? 0
  if (name === 'actionTargetIndex') return env.target ? env.actionTargetIds?.indexOf(env.target.id) ?? -1 : -1
  if (name === 'injuredAllyCount') return injuredAllyTargets(env.source, env.state?.units ?? [], env.skills, env.statusDefs).length
  if (name === 'combatEnded') return env.state?.result ? 1 : 0
  if (name === 'guardUsedThisRound') return env.state && env.source.flags.hostileActionGuardRound === env.state.round ? 1 : 0
  if (name === 'targetGuardUsedThisRound') return env.state && env.target?.flags.hostileActionGuardRound === env.state.round ? 1 : 0
  if (name === 'statusChance') return env.statusChance ?? 0
  if (name === 'statusApplied') return env.statusResult === 'applied' ? 1 : 0
  if (name === 'removedStatusRounds') return env.removedStatusRounds ?? 0
  if (name === 'removedStatusSkillLevel') return env.removedStatusSkillLevel ?? 0
  if (name === 'reviveBlocked') return statusesOf(env.source).some(s => env.statusDefs?.get(s.id)?.blocksRevive) ? 1 : 0
  if (name === 'targetDelayedRevival') return env.target && passiveIds(env.target).some(id => (env.target?.skillOverrides[id] ?? env.skills?.get(id))?.innate?.delayedRevivalRounds) ? 1 : 0
  if (name.startsWith('knownSkillLevel.')) {
    const id = name.slice('knownSkillLevel.'.length)
    return knowsSkill(env.source, id) ? skillLevelOf(env.source, id) : 0
  }
  if (name.startsWith('allyStandingPassiveCount.')) {
    const id = name.slice('allyStandingPassiveCount.'.length)
    return env.state?.units.filter(unit => unit.side === env.source.side && isStanding(unit) && passiveIds(unit).includes(id)).length ?? 0
  }
  if (name.startsWith('sourceSkillLevel.')) return skillLevelOf(env.source, name.slice('sourceSkillLevel.'.length))
  if (name.startsWith('targetBeforeRefresh.')) return env.targetBeforeRefresh?.[name.slice('targetBeforeRefresh.'.length) as keyof Unit['attrs']] ?? 0
  if (name === 'enemyPlayerCount' || name === 'enemyPlayers')
    return env.state?.units.filter(u => u.side !== env.source.side && u.kind === 'player').length ?? 0
  if (name.startsWith('ownedEnemyStatusCount.')) {
    const kind = name.slice('ownedEnemyStatusCount.'.length)
    return env.state?.units.filter(unit => unit.side !== env.source.side && unit.kind === 'player' &&
      findStatus(env, unit, { kinds: [kind], source: 'caster' }, env.source)).length ?? 0
  }
  if (name.startsWith('targetStatusAge.')) {
    const kind = name.slice('targetStatusAge.'.length)
    const status = findStatus(env, env.target, { kinds: [kind], source: 'caster' }, env.source)
    return status && env.state ? Math.max(0, env.state.round - status.appliedRound) : 0
  }
  if (name === 'targetSpellAttackedBySourceThisRound') return env.state && readMemory(env.target, 'spellAttackedRound', env.source.id) === env.state.round ? 1 : 0
  if (name === 'targetSpellHitBySourceThisRound') return env.state && readMemory(env.target, 'spellHitRound', env.source.id) === env.state.round ? 1 : 0
  if (name.startsWith('hasStatus.')) return Number(!!findStatus(env, env.source, { statusIds: [name.slice(10)] }))
  if (name.startsWith('allyDistinctOtherTagCount.')) {
    const prefix = `${name.slice(26)}.`
    const own = new Set(env.source.tags.filter(tag => tag.startsWith(prefix)))
    return new Set(env.state?.units.filter(unit => unit.side === env.source.side && isStanding(unit))
      .flatMap(unit => unit.tags.filter(tag => tag.startsWith(prefix) && !own.has(tag))) ?? []).size
  }
  if (name.startsWith('allySchoolCount.')) {
    const school = name.slice('allySchoolCount.'.length);
    return env.state?.units.filter(unit => unit.kind === 'player' && unit.side === env.source.side &&
      (unit.tags.includes('sect.' + school) || unit.skills.some(id =>
        id.startsWith(school + '.skill.') || (unit.skillOverrides[id] ?? env.skills?.get(id))?.school === school))).length ?? 0;
  }
  if (name === 'enemyCount') return env.state?.units.filter(u => u.side !== env.source.side && !u.flags.dead && !u.flags.downed && !u.flags.escaped && !u.flags.benched).length ?? 0
  if (name === 'allyStandingPlayers') return env.state?.units.filter(u => u.side === env.source.side && u.kind === 'player' && isStanding(u)).length ?? 0
  if (name === 'allyStandingPets') return env.state?.units.filter(u => u.side === env.source.side && u.kind === 'pet' && isStanding(u)).length ?? 0
  if (name === 'ownStandingPet') return env.state?.units.some(u => u.kind === 'pet' && u.ownerId === env.source.id && isStanding(u)) ? 1 : 0
  if (name === 'ownPetHp' || name === 'ownPetMaxHp') {
    const pet = env.state?.units.find(u => u.kind === 'pet' && u.ownerId === env.source.id && isStanding(u))
    return pet ? pet.attrs[name === 'ownPetHp' ? 'hp' : 'maxHp'] : 0
  }
  if (name === 'actionKillsTarget') return Number(!!env.target && hasActionDefeat(env.actionDefeats, 'defeated', env.target.id));
  if (name === 'normalTarget') return env.target && env.normalTargetIds?.includes(env.target.id) ? 1 : 0
  if (name === 'targetIsPet') return env.target?.kind === 'pet' ? 1 : 0
  if (name === 'targetSpellDamageTaken') return env.targetSpellDamageTaken ?? (env.target ? damageTakenFactor(env.target, 'spell') : 1)
  if (name === 'targetIsPlayer') return env.target?.kind === 'player' ? 1 : 0
  if (name === 'targetIsNpc') return env.target?.kind === 'npc' ? 1 : 0
  if (name === 'targetUntargetable') return Number(!!findStatus(env, env.target, { includeStatusFlags: ['untargetable'] }))
  if (name === 'targetDefending') return env.target?.flags.defending ? 1 : 0
  if (name.startsWith('targetFact.')) return readMemory(env.target, name.slice(11)) ?? 0
  if (name.startsWith('targetFactFromSource.')) {
    const key = name.slice('targetFactFromSource.'.length);
    return readMemory(env.target, key, env.source.id) ?? 0;
  }
  if (name.startsWith('sourceTag.')) return env.source.tags.includes(name.slice('sourceTag.'.length)) ? 1 : 0
  if (name.startsWith('targetResource.')) return env.target ? resourceBalance(resourceOf(env.target, name.slice(15))) : 0
  if (name === 'allyPetSkillUnused') return env.allyPetSkillUnused ? 1 : 0
  if (name.startsWith('targetKnown.')) return env.target && knowsSkill(env.target, name.slice(12)) ? 1 : 0
  if (name.startsWith('targetEffective.')) return env.target ? effectiveAttrs(env.target)[name.slice(16) as keyof Unit['attrs']] ?? 0 : 0
  if (name.startsWith('initialSource.')) return (env.initialSourceAttrs ?? effectiveAttrs(env.source))[name.slice('initialSource.'.length) as keyof Unit['attrs']] ?? 0
  if (name.startsWith('effective.')) return effectiveAttrs(env.source)[name.slice(10) as keyof Unit['attrs']] ?? 0
  if (name.startsWith('allyTagCount.')) return env.state?.units.filter(u => u.side === env.source.side && u.kind === 'player' && u.tags.includes(name.slice(13))).length ?? 0
  if (name.startsWith('known.')) return knowsSkill(env.source, name.slice(6)) ? 1 : 0
  if (name.startsWith('statusAge.')) {
    const status = findStatus(env, env.source, { kinds: [name.slice('statusAge.'.length)], source: 'caster' }, env.source)
    return status && env.state ? Math.max(0, env.state.round - status.appliedRound) : 0
  }
  if (name.startsWith('statusStacks.')) return findStatus(env, env.source, { kinds: [name.slice('statusStacks.'.length)] })?.stacks ?? 0
  if (name.startsWith('statusRounds.')) return findStatus(env, env.source, { kinds: [name.slice(13)] })?.remainingRounds ?? 0
  if (name.startsWith('targetStatusRounds.')) return findStatus(env, env.target, { kinds: [name.slice(19)] })?.remainingRounds ?? 0
  if (name.startsWith('targetStatusTickLevel.')) return findStatus(env, env.target,
    { kinds: [name.slice('targetStatusTickLevel.'.length)] })?.tickSkillLevel ?? 0
  if (name.startsWith('ownedTargetStatus.')) return Number(!!findStatus(env, env.target,
    { kinds: [name.slice(18)], source: 'caster' }, env.source))
  if (name.startsWith('initialOwnedTargetStatus.')) return env.target &&
    env.initialOwnedStatusKindsByTarget?.[env.target.id]?.includes(name.slice('initialOwnedTargetStatus.'.length)) ? 1 : 0
  if (name.startsWith('paidBarrier.')) return env.paidBarrierId === name.slice('paidBarrier.'.length) ? 1 : 0
  if (name.startsWith('ownedTargetStatusStacks.') && env.target) {
    const target = env.target;
    const match = { kinds: [name.slice('ownedTargetStatusStacks.'.length)], source: 'caster' as const };
    return statusesOf(target).reduce((sum, status) => sum + (matchesStatus(env, target, status, match, env.source) ? status.stacks : 0), 0)
  }
  if (name.startsWith('ownedTargetStatusRounds.')) return findStatus(env, env.target,
    { kinds: [name.slice('ownedTargetStatusRounds.'.length)], source: 'caster' }, env.source)?.remainingRounds ?? 0
  if (name.startsWith('ownedTargetStatusSkillLevel.')) return findStatus(env, env.target,
    { kinds: [name.slice('ownedTargetStatusSkillLevel.'.length)], source: 'caster' }, env.source)?.appliedSkillLevel ?? 0
  if (name === 'allyDownedPlayers') return env.state?.units.filter(u => u.side === env.source.side && u.kind === 'player' && u.flags.downed && !u.flags.escaped).length ?? 0
  if (name === 'allyMaxMagicAtk') return Math.max(0, ...(env.state?.units.filter(u => u.side === env.source.side && u.id !== env.source.id && u.kind === 'player').map(u => u.attrs.magicAtk) ?? []))
  if (name === 'targetDeployedPets') return env.state?.units.filter(u => u.kind === 'pet' && u.ownerId === env.target?.id && u.marks.includes('battle:deployed')).length ?? 0
  if (name === 'actionInitialSpeed') return env.actionInitialSpeed ?? effectiveAttrs(env.source).speed
  if (name === 'lastDirectPhysicalKillRound') return readMemory(env.source, 'lastDirectPhysicalKillRound') ?? -100
  if (name === "round") return env.state?.round ?? 0
  if (name === "entryRound") return env.source.entryRound ?? 0
  if (name === "spellActionsSinceEntry") return env.source.spellActionsSinceEntry ?? 0
  if (name === "enemyDownedPlayers") return env.state?.units.filter(u => u.side !== env.source.side && u.kind === "player" && u.flags.downed && !u.flags.escaped).length ?? 0
  if (name.startsWith("enemyStatus.") || name.startsWith("allyStatus.")) {
    const enemy = name.startsWith("enemyStatus.")
    const kind = name.slice(enemy ? 12 : 11)
    return env.state?.units.filter(u => (u.side !== env.source.side) === enemy && !u.flags.dead && !u.flags.escaped && !u.flags.benched &&
      (!enemy || !u.flags.downed) && findStatus(env, u, { kinds: [kind] })).length ?? 0
  }
  if (name === "originalResourceCost") return env.originalResourceCost ?? 0
  if (name.startsWith('originalResourceCost.')) return env.originalResourceCosts?.find(cost =>
    cost.resourceId === name.slice('originalResourceCost.'.length))?.amount ?? 0
  if (name === "resourceCost") return env.resourceCost ?? 0
  if (name === "healBase") return env.healBase ?? 0
  if (name.startsWith("resource.")) return resourceBalance(resourceOf(env.source, name.slice(9)))
  if (name.startsWith('resourceMax.')) return env.source.resources.find(r => r.id === name.slice('resourceMax.'.length))?.max ?? 0
  if (name.startsWith('nativeResource.')) return env.nativeSpell?.resourceBalances?.[name.slice('nativeResource.'.length)] ?? 0
  if (name.startsWith("fact.")) return readMemory(env.source, name.slice(5)) ?? 0
  if (name.startsWith('actionFact.')) return Number(env.actionFacts?.[name.slice('actionFact.'.length)] ?? 0)
  if (name.startsWith('initialFact.')) {
    const key = name.slice('initialFact.'.length);
    return (env.initialSourceFacts ? env.initialSourceFacts[key] : readMemory(env.source, key)) ?? 0;
  }
  if (name.startsWith("uses.")) return env.source.skillUses?.[name.slice(5)] ?? 0
  if (name === ExprVar.SkillLevel) return env.skillLevel
  if (name === ExprVar.Targets) return env.targets
  if (name === ExprVar.Damage) return env.damage ?? 0
  if (name === ExprVar.HitResourceFactor) return env.hitResourceFactor ?? 1
  if (name === ExprVar.PaidHpCost) return env.paidHpCost ?? 0
  if (name === ExprVar.PaidMpCost) return env.paidMpCost ?? 0
  if (name === ExprVar.TargetPendingAction) return env.targetPendingAction ? 1 : 0
  if (name === ExprVar.TargetAlreadyActed) return env.targetAlreadyActed ? 1 : 0
  if (name === ExprVar.TargetStanding) return env.target && isStanding(env.target) ? 1 : 0
  if (name === ExprVar.SampleCount) return env.sample?.count ?? 0
  if (name === ExprVar.SampleTotal) return env.sample?.total ?? 0
  if (name.startsWith('sampleValue.')) return env.sample?.values?.[name.slice('sampleValue.'.length)] ?? 0
  if (name.startsWith('targetGroupValue.')) {
    const key = name.slice('targetGroupValue.'.length);
    const member = env.target && env.targetGroupMemberValues?.get(env.target.id);
    return member?.[key] ?? env.targetGroupValues?.[key] ?? 0;
  }
  if (name === 'targetGroupIndex') return env.target ? env.targetGroupIds?.indexOf(env.target.id) ?? -1 : -1
  if (name === ExprVar.SourceIsDowned) return env.source.flags.downed ? 1 : 0
  if (name === ExprVar.SourceIsFirstStandingPlayer) return env.firstStandingPlayerId === env.source.id ? 1 : 0
  if (name === ExprVar.AllyStandingCount) return env.state?.units.filter(unit => unit.side === env.source.side && isStanding(unit)).length ?? 0
  if (name === 'targetIsSelf') return env.target?.id === env.source.id ? 1 : 0
  if (name === "roundHpDamage") {
    const loss = env.source.hpDamageThisRound
    return loss && loss.round === env.state?.round ? loss.amount : 0
  }
  if (name === "roundHpLoss") {
    const loss = env.source.hpLossThisRound
    return loss && loss.round === env.state?.round ? loss.amount : 0
  }
  if (name === ExprVar.ImpactDamage) return env.impactDamage ?? 0
  if (name === ExprVar.TargetStatusStacks) return env.targetStatusStacks ?? 0
  if (name === ExprVar.Level) return env.source.level
  const dotted = name.split(".")
  if (dotted.length === 2) {
    const root = dotted[0] === ExprVar.Source ? env.source : dotted[0] === ExprVar.Target ? env.target :
      dotted[0] === 'primaryTarget' ? env.primaryTarget : undefined
    if (!root) return 0
    return unitValue(root, dotted[1]);
  }
  return unitValue(env.source, name);
}
