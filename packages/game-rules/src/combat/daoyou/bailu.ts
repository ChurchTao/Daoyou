import {
  applyBarrier,
  applyRevive,
  applyStatus,
  combatModifiers,
  effectiveAttrs,
  evalExpr,
  isCleansableStatus,
  isReviveBlocked,
  isStanding,
  makeEnv,
  modifierValue,
  poolFor,
  removeStatus,
  resolveStatusEffect,
  resolveStrike,
  resourceOf,
  skillLevelOf,
  skillOf,
  type BattleContext,
  type SkillDef,
  type Unit,
} from '@daoyou/combat-core';
import { DamageKind, DamageOrigin, EventType, HookName, SkillTag, StatusHit, StatusRemoveReason, UnitKind } from '@daoyou/combat-core/enums';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { BAILU_SKILL_ID as SKILL, BAILU_STATUS_ID as STATUS, BAILU_V6_DEFINITION } from '@daoyou/game-content/sects/bailu';

const seals = {
  [SKILL.Shihun]: { status: STATUS.Soul, duration: 4 },
  [SKILL.Dingshen]: { status: STATUS.Still, duration: 3 },
  [SKILL.Luanshen]: { status: STATUS.Confusion, duration: 2 },
  [SKILL.Shiyi]: { status: STATUS.Memory, duration: 3 },
};
const bellSeals = [SKILL.Shihun, SKILL.Dingshen, SKILL.Luanshen] as const;
type SealSkillId = keyof typeof seals;

const passive = (unit: Unit, key: string) =>
  unit.passives.includes('bailu.passive.edict.' + key) || unit.passives.includes('bailu.passive.song.' + key);
const active = (unit: Unit, id: string) => unit.statuses.find(status => status.id === id);
const isBailu = (unit: Unit) => unit.tags.includes('sect.bailu') || unit.skills.some(id => id.startsWith('bailu.skill.'));
const isSealSkill = (id: string): id is SealSkillId => Object.hasOwn(seals, id);

function once(ctx: BattleContext, unit: Unit, key: string): boolean {
  const facts = unit.combatFacts ??= {};
  if (facts[key] === ctx.state.round) return false;
  facts[key] = ctx.state.round;
  return true;
}

function chance(ctx: BattleContext, source: Unit, id: string, rate: number, target?: Unit): boolean {
  const success = ctx.rng.chance(rate);
  ctx.emit({ type: EventType.ChanceResolved, branchId: 'bailu.' + id,
    sourceId: source.id, targetId: target?.id, chance: rate, success });
  return success;
}

function gainRage(ctx: BattleContext, unit: Unit, amount: number): void {
  const rage = resourceOf(unit, RAGE);
  if (!rage || (rage.max !== null && rage.current >= rage.max)) return;
  const before = rage.current;
  rage.current = Math.min(rage.max ?? Infinity, before + amount);
  ctx.emit({ type: EventType.ResourceChanged, sourceId: unit.id, unitId: unit.id, resourceId: RAGE, before, after: rage.current });
}

function sealLevel(source: Unit, id: SealSkillId): number {
  if (source.skillLevels[id] !== undefined) return source.skillLevels[id];
  if (id === SKILL.Dingshen) return source.combatFacts?.bailu_still_level ?? 0;
  if (id === SKILL.Luanshen) return source.combatFacts?.bailu_confusion_level ?? 0;
  return skillLevelOf(source, id);
}

function applySeal(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  id: SealSkillId,
  options: { direct?: boolean; guaranteed?: boolean; factor?: number; derived?: boolean } = {},
) {
  const skill = skillOf(ctx.skills, source, id) ?? BAILU_V6_DEFINITION.skills.find(entry => entry.definition.id === id)!.definition;
  const { status, duration } = seals[id];
  const level = sealLevel(source, id);
  const repeatedKey = 'bailu.confusion:' + target.id;
  const repeated = source.combatFacts?.[repeatedKey] ?? 0;
  const nextRoundPenalty = source.combatFacts?.bailu_still_penalty === ctx.state.round
    ? (passive(source, 'steady') ? 15 : 20) : 0;
  const dawn = options.direct && passive(source, 'dawn') && ctx.firstStandingPlayerId === source.id
    ? (target.kind === UnitKind.Player ? 3 : 2) : 0;
  const solitary = options.direct && id === SKILL.Shihun && source.combatFacts?.bailu_solitary ? 3 : 0;
  const increase = id === SKILL.Shiyi ? Math.min(10, Math.floor(level / 12)) : 0;
  const decline = options.direct && id === SKILL.Luanshen ? 8 * Math.min(3, repeated) : 0;
  const base = (skill.sealBase ?? 0) + increase + dawn + solitary - nextRoundPenalty - decline;
  const adjustment = id === SKILL.Shihun || id === SKILL.Dingshen
    ? Math.max(-1, Math.min(1, Math.trunc((source.level - target.level) / 20))) : 0;
  let defense = 0;
  if (id === SKILL.Shihun) {
    const prior = active(target, STATUS.Soul)?.attrMods.physicalDef ?? 0;
    const modifiers = combatModifiers(ctx, target, { target: source, kind: DamageKind.Physical });
    const bonus = modifierValue(modifiers, 'physicalDefenseAdd', target, source, undefined, ctx);
    defense = Math.max(0, effectiveAttrs(target).physicalDef - prior + bonus);
  }
  const result = resolveStatusEffect(ctx, source, target, { ...skill, sealBase: base },
    { type: 'applyStatus', statusId: status, duration: duration + adjustment, hit: StatusHit.Seal, chanceFactor: options.factor },
    { ...makeEnv(source, skill, [target]), skillLevel: level },
    { forceSeal: options.guaranteed, checkImmunityBeforeRoll: true, origin: options.derived ? DamageOrigin.HookDerived : undefined });
  if (result !== 'applied') return result;

  const applied = active(target, status)!;
  if (id === SKILL.Shihun)
    applied.attrMods.physicalDef = -Math.min(defense, Math.floor(0.25 * defense + level));
  if (id === SKILL.Shiyi && passive(source, 'cicada'))
    applied.snapshotModifiers = [{ sealResistanceAdd: -0.05 }];
  if (id === SKILL.Luanshen && options.direct)
    (source.combatFacts ??= {})[repeatedKey] = Math.min(3, repeated + 1);
  return result;
}

function isRootCast(ctx: BattleContext): boolean {
  return !ctx.invokedSkillDepth && !ctx.invokingAttackSkills && !ctx.currentAction?.spellRepeatFactor;
}

function castSeal(ctx: BattleContext, source: Unit, id: SealSkillId, target: Unit): void {
  const direct = isRootCast(ctx);
  const result = applySeal(ctx, source, target, id, { direct });
  if (!direct) return;
  if (id === SKILL.Dingshen) (source.combatFacts ??= {}).bailu_still_penalty = ctx.state.round + 1;
  if (id === SKILL.Shiyi) applyStatus(ctx, source, STATUS.Focus, passive(source, 'focus') ? 6 : 5, source.id);
  const landed = result === 'applied';
  if (landed && passive(source, 'moon') && once(ctx, source, 'bailu_moon'))
    applyStatus(ctx, source, STATUS.Moon, 1, source.id);
  if (passive(source, 'thunder') && applyStatus(ctx, source, STATUS.Thunder, 3, source.id) === 'applied')
    active(source, STATUS.Thunder)!.attrMods.magicAtk = (landed ? 0.8 : 0.4) * source.level;
  if (result === 'miss' && passive(source, 'review') && isStanding(target) &&
      chance(ctx, source, 'review', 0.15, target)) {
    applySeal(ctx, source, target, SKILL.Shiyi, { guaranteed: true });
  }
  if (!landed || id !== SKILL.Shihun) return;
  if (passive(source, 'repel') && once(ctx, source, 'bailu_repel')) gainRage(ctx, source, 5);
  const attack = skillOf(ctx.skills, source, SKILL.Zhuxie) ??
    BAILU_V6_DEFINITION.skills.find(entry => entry.definition.id === SKILL.Zhuxie)!.definition;
  if (passive(source, 'wing') && isStanding(target) && poolFor(ctx, source, attack).includes(target)) {
    resolveStrike(ctx, { source, target, kind: DamageKind.Spell, origin: DamageOrigin.HookDerived,
      skillId: SKILL.Shihun, skillLevel: source.skillLevels[SKILL.Zhuxie] ?? 0, schoolTerm: attack.schoolTerm,
      formula: attack.formula, coeff: 0.30, power: 0 });
  }
}

export function bailuGroupFactor(source: Unit, target: Unit, primary: boolean, derived = false): number {
  const terminal = primary && !derived && passive(source, 'terminal') && 2 * target.attrs.hp > target.attrs.maxHp ? 1.3 : 1;
  const ghost = passive(source, 'ghost') &&
    (target.passives.includes('beast.ghost') || target.passives.includes('beast.advanced-ghost')) ? 1.2 : 1;
  return terminal * ghost * (derived ? 0.5 : 1);
}

export function bailuGroupSealChance(source: Unit, low: boolean, shocked = false, derived = false): number {
  const spark = passive(source, 'spark') ? 0.05 : 0;
  const shock = shocked && passive(source, 'shock') ? 0.1 : 0;
  const terminal = low && !derived && passive(source, 'terminal') ? 1.3 : 1;
  return Math.min(1, (0.1 + spark + shock) * terminal) * (derived ? 0.5 : 1);
}

export function bailuBellSealFactor(level: number): number {
  return level < 90 ? 0.30 : level < 120 ? 0.35 : 0.40;
}

function groupCast(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[], snapshot?: Unit): boolean {
  const primary = targets[0];
  if (!primary) return false;
  const derived = snapshot !== undefined;
  const direct = !derived && isRootCast(ctx);
  const low = 2 * primary.attrs.hp < primary.attrs.maxHp;
  const primaryMaxHp = primary.attrs.maxHp;
  const primaryFactor = bailuGroupFactor(source, primary, direct, derived);
  let primaryImpact = false;
  let primaryDamage = 0;
  for (const target of targets) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const hit = resolveStrike(ctx, {
      source: snapshot ?? source,
      target,
      kind: DamageKind.Spell,
      origin: derived ? DamageOrigin.HookDerived : DamageOrigin.ActionDirect,
      coeff: 1,
      power: 0,
      skillId: skill.id,
      formula: skill.formula,
      skillLevel: skillLevelOf(source, skill.id),
      schoolTerm: skill.schoolTerm,
      splash: skill.splash,
      targetCount: targets.length,
      resultFactor: target === primary ? primaryFactor : bailuGroupFactor(source, target, false, derived),
      isPrimary: target === primary,
    });
    if (target === primary && hit) {
      primaryImpact = true;
      primaryDamage = hit.hpDamage;
    }
  }
  if (!isStanding(source) || !isStanding(primary) || source.kind !== UnitKind.Player ||
      (!derived && !direct) || !primaryImpact) return false;
  const rate = bailuGroupSealChance(source, low, primaryDamage * 5 > primaryMaxHp, derived);
  return chance(ctx, source, 'group_seal', rate, primary) &&
    applySeal(ctx, source, primary, SKILL.Shihun, { guaranteed: true, derived }) === 'applied';
}

function castGroup(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]): void {
  const before = effectiveAttrs(source).magicAtk;
  const landed = groupCast(ctx, source, skill, targets);
  if (!isRootCast(ctx) || !isStanding(source)) return;
  const pool = poolFor(ctx, source, skill).sort((a, b) =>
    effectiveAttrs(b).speed - effectiveAttrs(a).speed || a.slot - b.slot || a.id.localeCompare(b.id));
  const next = landed && passive(source, 'repeat') ? pool.find(target => !hasSeal(ctx, target)) : undefined;
  if (next && chance(ctx, source, 'repeat', 0.30, next)) {
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: 'bailu.repeat', name: '雷厉',
      sourceId: source.id, targetId: next.id });
    const count = Math.max(1, Math.floor(evalExpr(skill.targeting.count ?? 1, makeEnv(source, skill, [next]))));
    const snapshot = { ...source, attrs: { ...source.attrs, magicAtk: source.attrs.magicAtk + before - effectiveAttrs(source).magicAtk } };
    groupCast(ctx, source, skill, [next, ...pool.filter(target => target !== next)].slice(0, count), snapshot);
  }
  if (passive(source, 'trail') && once(ctx, source, 'bailu_trail') &&
      applyStatus(ctx, source, STATUS.Trail, 1, source.id) === 'applied') {
    const trail = active(source, STATUS.Trail)!;
    trail.attrMods.magicAtk = 0.2 * source.level * trail.stacks;
  }
}

function hasSeal(ctx: BattleContext, unit: Unit): boolean {
  return unit.statuses.some(status => ctx.statusDefs.get(status.id)?.isSeal);
}

function cleanse(ctx: BattleContext, source: Unit): void {
  for (const status of [...source.statuses]) {
    if (isCleansableStatus(ctx.statusDefs.get(status.id)))
      removeStatus(ctx, source, status.id, StatusRemoveReason.Dispel, status.sourceId);
  }
  applyStatus(ctx, source, STATUS.Clarity, 4, source.id);
  const shield = ctx.hooks.emit(HookName.OnBarrierCalc, { source, target: source, skillId: SKILL.Qingxin, barrier: 15 * source.level });
  applyBarrier(ctx, source, source, {
    id: 'bailu.barrier.qingxin', kind: 'bailu.barrier.qingxin', name: '清心护盾',
    amount: shield.barrier ?? 15 * source.level, duration: 5,
  });
}

function roundEnd(ctx: BattleContext, unit: Unit): void {
  if (ctx.state.result) return;
  if (passive(unit, 'bird') && isStanding(unit)) {
    const statuses = unit.statuses.filter(status => {
      const def = ctx.statusDefs.get(status.id);
      return def?.isSeal && isCleansableStatus(def);
    }).reverse().sort((a, b) => Number(a.id === STATUS.Memory) - Number(b.id === STATUS.Memory) || b.appliedRound - a.appliedRound);
    const seal = statuses[0];
    if (seal && chance(ctx, unit, 'bird', 0.20))
      removeStatus(ctx, unit, seal.id, StatusRemoveReason.Dispel, seal.sourceId);
  }
  const facts = unit.combatFacts;
  if (!facts || !unit.flags.downed || facts.bailu_downed !== ctx.state.round || isReviveBlocked(ctx, unit) ||
      !ctx.state.units.some(ally => ally.side === unit.side && isStanding(ally))) return;
  const first = ctx.firstStandingPlayerId === unit.id;
  const used = facts.bailu_revives ?? 0;
  const rate = first ? 0.35 : 0.20;
  if (used < (first ? 2 : 1) && chance(ctx, unit, 'revive', rate) &&
      applyRevive(ctx, unit, unit, unit.attrs.maxHp * rate, true)) facts.bailu_revives = used + 1;
}

export function bindBailuBattleRules(ctx: BattleContext): void {
  const members = ctx.state.units.filter(isBailu);
  if (!members.length) return;
  ctx.hooks.on(HookName.OnRoundStart, () => {
    if (ctx.state.round !== 1) return;
    for (const unit of members) {
      if (passive(unit, 'solitary') && unit.kind === UnitKind.Player &&
          members.filter(member => member.side === unit.side && member.kind === UnitKind.Player).length === 1)
        (unit.combatFacts ??= {}).bailu_solitary = 1;
    }
  });
  ctx.hooks.on(HookName.OnStatusResolved, ({ source, target, statusId, statusResult }) => {
    if (source && target && source.side !== target.side && statusId && statusResult === 'applied' &&
        ctx.statusDefs.get(statusId)?.isSeal && passive(target, 'shade') &&
        once(ctx, target, 'bailu_shade')) applyStatus(ctx, target, STATUS.Shade, 1, target.id);
  });
  ctx.hooks.on(HookName.AfterHit, ({ source, target, hpDamage, kind, origin, percentageDamage }) => {
    if (!source || !target || source.side === target.side || !isStanding(target) || target.attrs.hp <= 0 || !passive(target, 'phantom') ||
        active(target, STATUS.Guard) || origin !== DamageOrigin.ActionDirect || percentageDamage ||
        (kind !== DamageKind.Spell && kind !== DamageKind.Physical) ||
        (hpDamage ?? 0) * 10 <= target.attrs.maxHp * 3 || !once(ctx, target, 'bailu_phantom')) return;
    if (chance(ctx, target, 'phantom', 0.20)) applyStatus(ctx, target, STATUS.Guard, 5, target.id);
  });
  ctx.hooks.on(HookName.OnDeath, ({ target }) => {
    if (target?.flags.downed && passive(target, 'revive')) (target.combatFacts ??= {}).bailu_downed = ctx.state.round;
  });
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    for (const unit of members) roundEnd(ctx, unit);
  });
  ctx.hooks.on(HookName.AfterAction, ({ source, skillId }) => {
    if (!source || !skillId || ctx.currentAction?.failed || !passive(source, 'recollect') || !isRootCast(ctx)) return;
    const skill = skillOf(ctx.skills, source, skillId);
    if (!skill?.tags.includes(SkillTag.Art)) return;
    const cost = (skill.originalResourceCosts ?? skill.resourceCosts)?.find(cost => cost.resourceId === RAGE);
    if (cost && evalExpr(cost.amount, makeEnv(source, skill, [])) >= 135 && once(ctx, source, 'bailu_recollect'))
      gainRage(ctx, source, 10);
  });
}

export function applyBailuRule(ctx: BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]): void {
  if (key === 'bailu.qingxin') cleanse(ctx, source);
  if (key === 'bailu.seal' && targets[0] && isSealSkill(skill.id)) castSeal(ctx, source, skill.id, targets[0]);
  if (key === 'bailu.zhuxie') castGroup(ctx, source, skill, targets);
  if (key === 'bailu.jinsheng') {
    const factor = bailuBellSealFactor(skillLevelOf(source, skill.id));
    for (const [index, target] of targets.entries()) {
      const id = bellSeals[Math.floor(ctx.rng.next() * bellSeals.length)]!;
      applySeal(ctx, source, target, id, { guaranteed: index === 0, factor });
    }
  }
}
