/**
 * 技能数值表达式。只认 ATTR_NAMES 与 ExprVar/ExprFn，不要 eval。
 * 例：floor(skillLevel / 25) + 1、maxHp * 0.1。
 */
import { ATTR_NAMES } from "./constants.js"
import { ExprFn, ExprVar } from "./enums.js"
import type { EffectWhen, Expr, ExprEnv, SkillEffect, SpellStrikeOverrides, Unit } from "./types.js"
import { effectiveAttrs, isStanding } from './units.js'
import { injuredAllyTargets } from './unit-query.js'
import { borrowedPassiveIds, skillOf } from './skills.js'

export function evalExpr(expr: Expr | undefined, env: ExprEnv): number {
  if (expr === undefined) return 0
  if (typeof expr === "number") return expr
  const tokens = tokenize(expr)
  const parser = new Parser(tokens, env)
  const value = parser.parseExpr()
  parser.expectEnd()
  if (!Number.isFinite(value)) return 0
  return value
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

export function resolveSpellStrike(effect: Extract<SkillEffect, { type: 'spellHit' }>, env: ExprEnv,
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

/** Shared by fixed damage settlement and read-only evaluation. */
export function fixedHitPower(
  effect: Extract<SkillEffect, { type: 'fixedHit' }>,
  env: ExprEnv,
): number {
  const fraction = effect.targetHpFraction;
  if (!fraction) return evalExpr(effect.power, env);
  if (!env.target) return 0;
  const hp = fraction.basis === 'max' ? env.target.attrs.maxHp : env.target.attrs.hp;
  const cap = fraction.cap === undefined ? Infinity : evalExpr(fraction.cap, env);
  return Math.max(0, Math.floor(Math.min(hp * fraction.ratio, cap)));
}

function bindUnit(unit: Unit): Record<string, number> {
  const out: Record<string, number> = { level: unit.level, wound: unit.wound }
  for (const key of ATTR_NAMES) out[key] = unit.attrs[key]
  return out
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
  private i = 0
  constructor(
    private readonly tokens: Tok[],
    private readonly env: ExprEnv,
  ) {}

  parseExpr(): number {
    return this.parseCompare()
  }

  private parseCompare(): number {
    const left = this.parseAdd()
    const op = this.op()
    if (op === ">" || op === "<" || op === ">=" || op === "<=" || op === "==") {
      this.bumpOp()
      const right = this.parseAdd()
      if (op === ">") return left > right ? 1 : 0
      if (op === "<") return left < right ? 1 : 0
      if (op === ">=") return left >= right ? 1 : 0
      if (op === "<=") return left <= right ? 1 : 0
      return left === right ? 1 : 0
    }
    return left
  }

  expectEnd(): void {
    if (this.i < this.tokens.length) {
      throw new Error("unexpected trailing tokens in expr")
    }
  }

  private parseAdd(): number {
    let left = this.parseMul()
    while (this.op() === "+" || this.op() === "-") {
      const op = this.bumpOp()
      const right = this.parseMul()
      left = op === "+" ? left + right : left - right
    }
    return left
  }

  private parseMul(): number {
    let left = this.parseUnary()
    while (this.op() === "*" || this.op() === "/") {
      const op = this.bumpOp()
      const right = this.parseUnary()
      left = op === "*" ? left * right : right === 0 ? 0 : left / right
    }
    return left
  }

  private parseUnary(): number {
    if (this.op() === "-") {
      this.bumpOp()
      return -this.parseUnary()
    }
    if (this.op() === "+") {
      this.bumpOp()
      return this.parseUnary()
    }
    return this.parsePrimary()
  }

  private parsePrimary(): number {
    const tok = this.peek()
    if (!tok) throw new Error("unexpected end of expr")
    if (tok.kind === "num") {
      this.i++
      return tok.value
    }
    if (tok.kind === "id") {
      this.i++
      if (this.op() === "(") return this.callFn(tok.value)
      return this.lookup(tok.value)
    }
    if (tok.kind === "op" && tok.value === "(") {
      this.i++
      const inner = this.parseExpr()
      if (this.op() !== ")") throw new Error("missing )")
      this.i++
      return inner
    }
    throw new Error(`unexpected token ${JSON.stringify(tok)}`)
  }

  private callFn(name: string): number {
    if (this.op() !== "(") throw new Error(`expected ( after ${name}`)
    this.i++
    const args: number[] = []
    if (this.op() !== ")") {
      args.push(this.parseExpr())
      while (this.op() === ",") {
        this.i++
        args.push(this.parseExpr())
      }
    }
    if (this.op() !== ")") throw new Error(`missing ) after ${name}`)
    this.i++
    if (name === ExprFn.Ceil) return Math.ceil(args[0] ?? 0)
    if (name === ExprFn.Floor) return Math.floor(args[0] ?? 0)
    if (name === ExprFn.Min) return Math.min(...args)
    if (name === ExprFn.Max) return Math.max(...args)
    if (name === ExprFn.If) return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0)
    throw new Error(`unknown function ${name}`)
  }

  private lookup(name: string): number {
    if (name === ExprVar.StrikeCrit) return Number(Boolean(this.env.strikeCrit));
    if (name === ExprVar.UnprotectedDamage) return this.env.unprotectedDamage ?? 0;
    if (name === ExprVar.PhysicalStrikeAttempts) return this.env.physicalStrikeAttempts ?? 0;
    if (name === ExprVar.DirectPhysicalDefeatCount) return this.env.actionDefeats?.filter(defeat => defeat.outcome === 'directPhysical').length ?? 0;
    if (name === ExprVar.DirectPhysicalDefeatedTarget)
      return Number(Boolean(this.env.target && this.env.actionDefeats?.some(defeat => defeat.targetId === this.env.target?.id && defeat.outcome === 'directPhysical')));
    if (name === ExprVar.SkippingAction) return Number(Boolean(this.env.source.flags.skipNextAction));
    if (name.startsWith('borrowedPassiveCount.')) {
      const id = name.slice('borrowedPassiveCount.'.length);
      const skill = this.env.skills && skillOf(this.env.skills, this.env.source, id);
      return borrowedPassiveIds(this.env.source, skill?.passiveBorrowing).length;
    }
    if (name.startsWith('borrowedPassive.')) {
      const [key, ...candidate] = name.slice('borrowedPassive.'.length).split('.');
      return Number(Boolean(this.env.source.combatFacts?.[`${key}:${candidate.join('.')}`]));
    }
    if (name === 'actionTargetCount') return this.env.actionTargetIds?.length ?? 0
    if (name === 'actionTargetIndex') return this.env.target ? this.env.actionTargetIds?.indexOf(this.env.target.id) ?? -1 : -1
    if (name === 'injuredAllyCount') return injuredAllyTargets(this.env.source, this.env.state?.units ?? [], this.env.skills, this.env.statusDefs).length
    if (name === 'combatEnded') return this.env.state?.result ? 1 : 0
    if (name === 'guardUsedThisRound') return this.env.state && this.env.source.flags.hostileActionGuardRound === this.env.state.round ? 1 : 0
    if (name === 'targetGuardUsedThisRound') return this.env.state && this.env.target?.flags.hostileActionGuardRound === this.env.state.round ? 1 : 0
    if (name === 'statusChance') return this.env.statusChance ?? 0
    if (name === 'statusApplied') return this.env.statusResult === 'applied' ? 1 : 0
    if (name === 'statusDuration') return this.env.statusDuration ?? 0
    if (name === 'removedStatusRounds') return this.env.removedStatusRounds ?? 0
    if (name === 'removedStatusSkillLevel') return this.env.removedStatusSkillLevel ?? 0
    if (name === 'reviveBlocked') return this.env.source.statuses.some(s => this.env.statusDefs?.get(s.id)?.blocksRevive) ? 1 : 0
    if (name === 'targetDelayedRevival') return this.env.target?.passives.some(id => (this.env.target?.skillOverrides[id] ?? this.env.skills?.get(id))?.innate?.delayedRevivalRounds) ? 1 : 0
    if (name.startsWith('knownSkillLevel.')) {
      const id = name.slice('knownSkillLevel.'.length)
      return this.env.source.skills.includes(id) || this.env.source.passives.includes(id) ? skillLevelOf(this.env.source, id) : 0
    }
    if (name.startsWith('allyStandingPassiveCount.')) {
      const id = name.slice('allyStandingPassiveCount.'.length)
      return this.env.state?.units.filter(unit => unit.side === this.env.source.side && isStanding(unit) && unit.passives.includes(id)).length ?? 0
    }
    if (name.startsWith('sourceSkillLevel.')) return skillLevelOf(this.env.source, name.slice('sourceSkillLevel.'.length))
    if (name.startsWith('targetBeforeRefresh.')) return this.env.targetBeforeRefresh?.[name.slice('targetBeforeRefresh.'.length) as keyof Unit['attrs']] ?? 0
    if (name === 'enemyPlayerCount') return this.env.state?.units.filter(u => u.side !== this.env.source.side && u.kind === 'player').length ?? 0
    if (name.startsWith('ownedEnemyStatusCount.')) {
      const kind = name.slice('ownedEnemyStatusCount.'.length)
      return this.env.state?.units.filter(u => u.side !== this.env.source.side && u.kind === 'player' && u.statuses.some(s => s.kind === kind && s.sourceId === this.env.source.id)).length ?? 0
    }
    if (name.startsWith('targetStatusAge.')) {
      const kind = name.slice('targetStatusAge.'.length)
      const status = this.env.target?.statuses.find(s => s.kind === kind && s.sourceId === this.env.source.id)
      return status && this.env.state ? Math.max(0, this.env.state.round - status.appliedRound) : 0
    }
    if (name === 'targetSpellAttackedBySourceThisRound') return this.env.state && this.env.target?.combatFacts?.[`spellAttackedRound:${this.env.source.id}`] === this.env.state.round ? 1 : 0
    if (name === 'targetSpellHitBySourceThisRound') return this.env.state && this.env.target?.combatFacts?.[`spellHitRound:${this.env.source.id}`] === this.env.state.round ? 1 : 0
    if (name.startsWith('hasStatus.')) return this.env.source.statuses.some(s => s.id === name.slice(10)) ? 1 : 0
    if (name.startsWith('allyDistinctOtherTagCount.')) {
      const prefix = `${name.slice(26)}.`
      const own = new Set(this.env.source.tags.filter(tag => tag.startsWith(prefix)))
      return new Set(this.env.state?.units.filter(unit => unit.side === this.env.source.side && isStanding(unit))
        .flatMap(unit => unit.tags.filter(tag => tag.startsWith(prefix) && !own.has(tag))) ?? []).size
    }
    if (name.startsWith('allySchoolCount.')) {
      const school = name.slice('allySchoolCount.'.length);
      return this.env.state?.units.filter(unit => unit.kind === 'player' && unit.side === this.env.source.side &&
        (unit.tags.includes('sect.' + school) || unit.skills.some(id =>
          id.startsWith(school + '.skill.') || (unit.skillOverrides[id] ?? this.env.skills?.get(id))?.school === school))).length ?? 0;
    }
    if (name === 'enemyCount') return this.env.state?.units.filter(u => u.side !== this.env.source.side && !u.flags.dead && !u.flags.downed && !u.flags.escaped && !u.flags.benched).length ?? 0
    if (name === 'allyStandingPlayers') return this.env.state?.units.filter(u => u.side === this.env.source.side && u.kind === 'player' && isStanding(u)).length ?? 0
    if (name === 'allyStandingPets') return this.env.state?.units.filter(u => u.side === this.env.source.side && u.kind === 'pet' && isStanding(u)).length ?? 0
    if (name === 'ownStandingPet') return this.env.state?.units.some(u => u.kind === 'pet' && u.ownerId === this.env.source.id && isStanding(u)) ? 1 : 0
    if (name === 'ownPetHp' || name === 'ownPetMaxHp') {
      const pet = this.env.state?.units.find(u => u.kind === 'pet' && u.ownerId === this.env.source.id && isStanding(u))
      return pet ? pet.attrs[name === 'ownPetHp' ? 'hp' : 'maxHp'] : 0
    }
    if (name === 'actionKillsTarget') return this.env.target && this.env.actionDefeats?.some(defeat => defeat.targetId === this.env.target?.id && defeat.outcome !== 'zero') ? 1 : 0
    if (name === 'normalTarget') return this.env.target && this.env.normalTargetIds?.includes(this.env.target.id) ? 1 : 0
    if (name === 'enemyPlayers') return this.env.state?.units.filter(u => u.side !== this.env.source.side && u.kind === 'player').length ?? 0
    if (name === 'targetIsPet') return this.env.target?.kind === 'pet' ? 1 : 0
    if (name === 'targetIsPlayer') return this.env.target?.kind === 'player' ? 1 : 0
    if (name === 'targetIsNpc') return this.env.target?.kind === 'npc' ? 1 : 0
    if (name === 'targetUntargetable') return this.env.target?.statuses.some(status => this.env.statusDefs?.get(status.id)?.untargetable) ? 1 : 0
    if (name === 'targetDefending') return this.env.target?.flags.defending ? 1 : 0
    if (name.startsWith('targetFact.')) return this.env.target?.combatFacts?.[name.slice(11)] ?? 0
    if (name.startsWith('targetFactFromSource.')) {
      const key = name.slice('targetFactFromSource.'.length);
      return this.env.target?.combatFacts?.[`${key}:${this.env.source.id}`] ?? 0;
    }
    if (name.startsWith('sourceTag.')) return this.env.source.tags.includes(name.slice('sourceTag.'.length)) ? 1 : 0
    if (name.startsWith('targetResource.')) return this.env.target?.resources.find(resource => resource.id === name.slice(15))?.current ?? 0
    if (name === 'allyPetSkillUnused') return this.env.allyPetSkillUnused ? 1 : 0
    if (name.startsWith('targetKnown.')) return this.env.target && [...this.env.target.skills, ...this.env.target.passives].includes(name.slice(12)) ? 1 : 0
    if (name.startsWith('targetEffective.')) return this.env.target ? effectiveAttrs(this.env.target)[name.slice(16) as keyof Unit['attrs']] ?? 0 : 0
    if (name.startsWith('initialSource.')) return (this.env.initialSourceAttrs ?? effectiveAttrs(this.env.source))[name.slice('initialSource.'.length) as keyof Unit['attrs']] ?? 0
    if (name.startsWith('effective.')) return effectiveAttrs(this.env.source)[name.slice(10) as keyof Unit['attrs']] ?? 0
    if (name.startsWith('allyTagCount.')) return this.env.state?.units.filter(u => u.side === this.env.source.side && u.kind === 'player' && u.tags.includes(name.slice(13))).length ?? 0
    if (name.startsWith('known.')) return [...this.env.source.skills, ...this.env.source.passives].includes(name.slice(6)) ? 1 : 0
    if (name.startsWith('statusAge.')) {
      const status = this.env.source.statuses.find(s => s.kind === name.slice('statusAge.'.length) && s.sourceId === this.env.source.id)
      return status && this.env.state ? Math.max(0, this.env.state.round - status.appliedRound) : 0
    }
    if (name.startsWith('statusStacks.')) return this.env.source.statuses.find(s => s.kind === name.slice('statusStacks.'.length))?.stacks ?? 0
    if (name.startsWith('statusRounds.')) return this.env.source.statuses.find(s => s.kind === name.slice(13))?.remainingRounds ?? 0
    if (name.startsWith('targetStatusRounds.')) return this.env.target?.statuses.find(s => s.kind === name.slice(19))?.remainingRounds ?? 0
    if (name.startsWith('targetStatusTickLevel.')) return this.env.target?.statuses
      .find(status => status.kind === name.slice('targetStatusTickLevel.'.length))?.tickSkillLevel ?? 0
    if (name.startsWith('ownedTargetStatus.')) return this.env.target?.statuses.some(s => s.kind === name.slice(18) && s.sourceId === this.env.source.id) ? 1 : 0
    if (name.startsWith('initialOwnedTargetStatus.')) return this.env.target &&
      this.env.initialOwnedStatusKindsByTarget?.[this.env.target.id]?.includes(name.slice('initialOwnedTargetStatus.'.length)) ? 1 : 0
    if (name.startsWith('paidBarrier.')) return this.env.paidBarrierId === name.slice('paidBarrier.'.length) ? 1 : 0
    if (name === 'targetMatchesRequestedPrimary') return this.env.requestedPrimaryId === undefined ||
      this.env.target?.id === this.env.requestedPrimaryId ? 1 : 0
    if (name.startsWith('ownedTargetStatusStacks.')) return this.env.target?.statuses
      .filter(s => s.kind === name.slice('ownedTargetStatusStacks.'.length) && s.sourceId === this.env.source.id)
      .reduce((sum, status) => sum + status.stacks, 0) ?? 0
    if (name.startsWith('ownedTargetStatusRounds.')) return this.env.target?.statuses
      .find(s => s.kind === name.slice('ownedTargetStatusRounds.'.length) && s.sourceId === this.env.source.id)?.remainingRounds ?? 0
    if (name.startsWith('ownedTargetStatusSkillLevel.')) return this.env.target?.statuses
      .find(s => s.kind === name.slice('ownedTargetStatusSkillLevel.'.length) && s.sourceId === this.env.source.id)?.appliedSkillLevel ?? 0
    if (name === 'allyDownedPlayers') return this.env.state?.units.filter(u => u.side === this.env.source.side && u.kind === 'player' && u.flags.downed && !u.flags.escaped).length ?? 0
    if (name === 'allyMaxMagicAtk') return Math.max(0, ...(this.env.state?.units.filter(u => u.side === this.env.source.side && u.id !== this.env.source.id && u.kind === 'player').map(u => u.attrs.magicAtk) ?? []))
    if (name === 'targetDeployedPets') return this.env.state?.units.filter(u => u.kind === 'pet' && u.ownerId === this.env.target?.id && u.marks.includes('battle:deployed')).length ?? 0
    if (name === 'actionInitialSpeed') return this.env.actionInitialSpeed ?? effectiveAttrs(this.env.source).speed
    if (name === 'lastDirectPhysicalKillRound') return this.env.source.combatFacts?.lastDirectPhysicalKillRound ?? -100
    if (name === "round") return this.env.state?.round ?? 0
    if (name === "entryRound") return this.env.source.entryRound ?? 0
    if (name === "spellActionsSinceEntry") return this.env.source.spellActionsSinceEntry ?? 0
    if (name === "enemyDownedPlayers") return this.env.state?.units.filter(u => u.side !== this.env.source.side && u.kind === "player" && u.flags.downed && !u.flags.escaped).length ?? 0
    if (name.startsWith("enemyStatus.") || name.startsWith("allyStatus.")) {
      const enemy = name.startsWith("enemyStatus.")
      const kind = name.slice(enemy ? 12 : 11)
      return this.env.state?.units.filter(u => (u.side !== this.env.source.side) === enemy && !u.flags.dead && !u.flags.escaped && !u.flags.benched && (!enemy || !u.flags.downed) && u.statuses.some(s => s.kind === kind)).length ?? 0
    }
    if (name === "originalResourceCost") return this.env.originalResourceCost ?? 0
    if (name.startsWith('originalResourceCost.')) return this.env.originalResourceCosts?.find(cost =>
      cost.resourceId === name.slice('originalResourceCost.'.length))?.amount ?? 0
    if (name === "resourceCost") return this.env.resourceCost ?? 0
    if (name === "heal") return this.env.heal ?? 0
    if (name === "healBase") return this.env.healBase ?? 0
    if (name.startsWith("resource.")) return this.env.source.resources.find(r => r.id === name.slice(9))?.current ?? 0
  if (name.startsWith('resourceMax.')) return this.env.source.resources.find(r => r.id === name.slice('resourceMax.'.length))?.max ?? 0
  if (name.startsWith('nativeResource.')) return this.env.nativeResourceBalances?.[name.slice('nativeResource.'.length)] ?? 0
    if (name.startsWith("fact.")) return this.env.source.combatFacts?.[name.slice(5)] ?? 0
    if (name.startsWith('actionFact.')) return Number(this.env.actionFacts?.[name.slice('actionFact.'.length)] ?? 0)
    if (name.startsWith('initialFact.')) return (this.env.initialSourceFacts ?? this.env.source.combatFacts)?.[name.slice('initialFact.'.length)] ?? 0
    if (name.startsWith("uses.")) return this.env.source.skillUses?.[name.slice(5)] ?? 0
    if (name === ExprVar.SkillLevel) return this.env.skillLevel
    if (name === ExprVar.Targets) return this.env.targets
    if (name === ExprVar.Damage) return this.env.damage ?? 0
    if (name === ExprVar.HitResourceFactor) return this.env.hitResourceFactor ?? 1
    if (name === ExprVar.ResourceOverflow) return this.env.resourceOverflow ?? 0
    if (name === ExprVar.PaidHpCost) return this.env.paidHpCost ?? 0
    if (name === ExprVar.PaidMpCost) return this.env.paidMpCost ?? 0
    if (name === ExprVar.NativeDefeatCount) return this.env.nativeDefeatedIds?.length ?? 0
    if (name === ExprVar.NativePrimaryDefeated) return this.env.primaryTargetId && this.env.nativeDefeatedIds?.includes(this.env.primaryTargetId) ? 1 : 0
    if (name === ExprVar.NativeSpellHits) return this.env.target ? this.env.nativeSpell?.impacts[this.env.target.id]?.spellHits ?? 0 : 0
    if (name === ExprVar.NativeImpactDamage) return this.env.target ? this.env.nativeSpell?.impacts[this.env.target.id]?.amount ?? 0 : 0
    if (name === ExprVar.ChangedStatusCount) return this.env.changedStatuses?.count ?? 0
    if (name === ExprVar.TargetChangedStatusCount) return this.env.target ? this.env.changedStatuses?.byTarget?.get(this.env.target.id) ?? 0 : 0
    if (name === ExprVar.ChangedOrdinarySealCount) return this.env.changedStatuses?.ordinarySealCount ?? 0
    if (name === ExprVar.ChangedCurrentRoundSealCount) return this.env.changedStatuses?.currentRoundSealCount ?? 0
    if (name === ExprVar.TargetPendingAction) return this.env.targetPendingAction ? 1 : 0
    if (name === ExprVar.TargetAlreadyActed) return this.env.targetAlreadyActed ? 1 : 0
    if (name === ExprVar.TargetStanding) return this.env.target && isStanding(this.env.target) ? 1 : 0
    if (name === ExprVar.AttackHitCount) return this.env.attackOutcome?.hitCount ?? 0
    if (name === ExprVar.AttackDefeatCount) return this.env.attackOutcome?.defeatCount ?? 0
    if (name === ExprVar.AttackPrimaryHit) return this.env.attackOutcome?.primaryHit ? 1 : 0
    if (name === ExprVar.AttackPrimaryDefeated) return this.env.attackOutcome?.primaryDefeated ? 1 : 0
    if (name === ExprVar.AttackPrimaryHpDamage) return this.env.attackOutcome?.primaryHpDamage ?? 0
    if (name === ExprVar.StrikeDispelCount) return this.env.strikeDispelCount ?? 0
    if (name === ExprVar.StrikeDispelLimit) return this.env.strikeDispelLimit ?? 0
    if (name === ExprVar.StrikeOverkill) return this.env.strikeOverkill ?? 0
    if (name === ExprVar.StrikeDefeated) return this.env.strikeDefeated ? 1 : 0
    if (name === ExprVar.SampleCount) return this.env.sample?.count ?? 0
    if (name === ExprVar.SampleTotal) return this.env.sample?.total ?? 0
    if (name.startsWith('sampleValue.')) return this.env.sample?.values?.[name.slice('sampleValue.'.length)] ?? 0
    if (name.startsWith('targetGroupValue.')) {
      const key = name.slice('targetGroupValue.'.length);
      const member = this.env.target && this.env.targetGroupMemberValues?.get(this.env.target.id);
      return member?.[key] ?? this.env.targetGroupValues?.[key] ?? 0;
    }
    if (name === 'targetGroupIndex') return this.env.target ? this.env.targetGroupIds?.indexOf(this.env.target.id) ?? -1 : -1
    if (name === ExprVar.ResolvedHits) return this.env.resolvedHits ?? 0
    if (name === ExprVar.SourceIsDowned) return this.env.source.flags.downed ? 1 : 0
    if (name === ExprVar.SourceIsFirstStandingPlayer) return this.env.firstStandingPlayerId === this.env.source.id ? 1 : 0
    if (name === ExprVar.AllyStandingCount) return this.env.state?.units.filter(unit => unit.side === this.env.source.side && isStanding(unit)).length ?? 0
    if (name === ExprVar.RestoredCount) return this.env.healingOutcome?.restoredCount ?? 0
    if (name === ExprVar.RestoredPlayerCount) return this.env.healingOutcome?.restoredPlayerCount ?? 0
    if (name === 'targetIsSelf') return this.env.target?.id === this.env.source.id ? 1 : 0
    if (name === ExprVar.HpDamage) return this.env.hpDamage ?? 0
    if (name === "roundHpDamage") {
      const loss = this.env.source.hpDamageThisRound
      return loss && loss.round === this.env.state?.round ? loss.amount : 0
    }
    if (name === "roundHpLoss") {
      const loss = this.env.source.hpLossThisRound
      return loss && loss.round === this.env.state?.round ? loss.amount : 0
    }
    if (name === ExprVar.ImpactDamage) return this.env.impactDamage ?? 0
    if (name === ExprVar.TargetStatusStacks) return this.env.targetStatusStacks ?? 0
    if (name === ExprVar.Level) return this.env.source.level
    const dotted = name.split(".")
    if (dotted.length === 2) {
      const root = dotted[0] === ExprVar.Source ? this.env.source : dotted[0] === ExprVar.Target ? this.env.target :
        dotted[0] === 'primaryTarget' ? this.env.primaryTarget : undefined
      if (!root) return 0
      const bound = bindUnit(root)
      return bound[dotted[1]] ?? 0
    }
    const bound = bindUnit(this.env.source)
    return bound[name] ?? 0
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
