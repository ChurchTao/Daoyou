import {
  advanceRoundEndDot, applyBarrier, applyEffect, applyHeal, applyRevive, applyStatus, effectiveAttrs, interceptHostileAction, isStanding,
  makeEnv, poolFor, removeStatus, resolveStatusEffect, resolveStrike, skillLevelOf, skillOf,
  type BattleContext, type SkillDef, type Unit,
} from '@daoyou/combat-core';
import {
  DamageKind, DamageOrigin, EffectType, EventType, FormulaFamily, HookName, SkillTag, StatusCategory, StatusHit,
  StatusRemoveReason, UnitKind,
} from '@daoyou/combat-core/enums';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { YOUDU_SKILL_ID as Skill, YOUDU_STATUS_ID as Status } from '@daoyou/game-content/sects/youdu';

const hasNode = (unit: Unit, path: 'soul_judge' | 'poison_master', node: string) =>
  unit.passives.includes(`youdu.passive.${path}.${node}`);
const judge = (unit: Unit, node: string) => hasNode(unit, 'soul_judge', node);
const poisonPath = (unit: Unit, node: string) => hasNode(unit, 'poison_master', node);
const active = (unit: Unit, id: string) => unit.statuses.find(status => status.id === id);
const poisonOn = (unit: Unit) => unit.statuses.find(status => status.kind === 'youdu.poison');
const casterOf = (ctx: BattleContext, id: string) => ctx.state.units.find(unit => unit.id === id);

function chance(ctx: BattleContext, source: Unit, key: string, ratio: number, target?: Unit) {
  if (ratio <= 0) return false;
  const success = ctx.rng.chance(ratio);
  ctx.emit({ type: EventType.ChanceResolved, branchId: 'youdu.' + key, sourceId: source.id, targetId: target?.id,
    chance: ratio, success });
  return success;
}

function oncePerRound(ctx: BattleContext, source: Unit, key: string) {
  const data = source.combatFacts ??= {};
  if (data[key] === ctx.state.round) return false;
  data[key] = ctx.state.round;
  return true;
}

function apply(ctx: BattleContext, source: Unit, target: Unit, id: string, rounds: number, value = 0) {
  const env = { source, target, skillLevel: value, targets: 1 };
  return applyStatus(ctx, target, id, rounds, source.id, { env }) === 'applied';
}

function hostileStatus(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, id: string, duration: number, level = 0) {
  return resolveStatusEffect(ctx, source, target, skill,
    { type: EffectType.ApplyStatus, statusId: id, duration, hit: StatusHit.Always },
    { source, target, skillLevel: level, targets: 1 }) === 'applied';
}

function fixedStrike(ctx: BattleContext, source: Unit, target: Unit, skillId: string | undefined, power: number,
  origin: typeof DamageOrigin.ActionDirect | typeof DamageOrigin.HookDerived = DamageOrigin.ActionDirect) {
  if (power <= 0) return;
  return resolveStrike(ctx, { source, target, skillId, kind: DamageKind.Fixed, coeff: 1, power, origin, formula: FormulaFamily.Fixed });
}

function rage(ctx: BattleContext, source: Unit, skill: SkillDef, amount: number) {
  applyEffect(ctx, source, skill, { type: EffectType.ModifyResource, resourceId: RAGE, amount }, [], makeEnv(source, skill, []));
}

function defenseDown(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, primary: boolean) {
  const level = skillLevelOf(source, Skill.Siphon);
  const previous = active(target, Status.Siphon)?.attrMods.physicalDef ?? 0;
  const defense = Math.max(0, effectiveAttrs(target).physicalDef - previous);
  const activeCast = skill.id === Skill.Siphon;
  const enhanced = activeCast && primary && judge(source, 'primary_def');
  const original = Math.min(Math.floor(defense * 0.20), Math.floor(1.5 * level) + Math.floor(defense * 0.08));
  const reduction = enhanced ? Math.min(Math.floor(defense * 0.25), original + Math.floor(0.4 * level)) : original;
  const rounds = activeCast && poisonPath(source, 'long_siphon') ? 5 : 4;
  hostileStatus(ctx, source, skill, target, Status.Siphon, rounds, reduction);
}

function edict(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]) {
  const physical = skill.tags.includes(SkillTag.Physical);
  const level = skillLevelOf(source, skill.id);
  for (const [index, target] of targets.entries()) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const coeff = index ? 0.75 : physical ? 0.95 : 0.90;
    const hit = resolveStrike(ctx, { source, target, skillId: skill.id, skillLevel: level,
      kind: physical ? DamageKind.Physical : DamageKind.Spell, targetCount: targets.length,
      power: Math.floor(level * (physical ? 0.75 : 0.55)), coeff, checkHit: physical, isPrimary: index === 0 });
    if (index === 0 && hit && isStanding(target) && source.kind === UnitKind.Player)
      defenseDown(ctx, source, skill, target, true);
  }
}

function applyPoison(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, rounds: number, level: number) {
  const previous = poisonOn(target);
  if (previous && previous.sourceId !== source.id &&
      (previous.remainingRounds > rounds ||
        (previous.remainingRounds === rounds && (previous.tickSkillLevel ?? 0) >= level))) return false;
  const id = poisonPath(source, 'poison_mana') ? Status.PoisonMana : Status.Poison;
  if (!hostileStatus(ctx, source, skill, target, id, rounds, level)) return false;
  const next = poisonOn(target);
  if (next && previous?.advancedTickRound === ctx.state.round) next.advancedTickRound = ctx.state.round;
  return true;
}

export function youduPoisonBudget(source: Unit, targetHp: number, attrs = effectiveAttrs(source)) {
  const level = skillLevelOf(source, Skill.Wither);
  const damage = Math.min(15 * level, Math.floor(0.10 * targetHp + 0.10 * attrs.magicAtk + 1.37 * level) +
    (poisonPath(source, 'poison_power') ? Math.floor(0.4 * level) : 0));
  const healing = Math.floor(0.35 * damage + 2 * level + 0.60 * attrs.healPower);
  return { level, healing, damage };
}

function wither(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit) {
  const { level, healing, damage } = youduPoisonBudget(source, target.attrs.hp);
  const allies = ctx.state.units.filter(ally => ally.side === source.side && ally.kind === UnitKind.Player && isStanding(ally))
    .map(ally => ({ ally, injured: ally.attrs.hp / Math.max(1, ally.attrs.maxHp) < 0.40 }));

  const existing = poisonOn(target);
  if (existing?.sourceId === source.id && poisonPath(source, 'poison_tick') &&
      oncePerRound(ctx, source, 'youdu_poison_tick') && advanceRoundEndDot(ctx, target, existing)) {
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: 'youdu.poison_tick', name: '索命',
      sourceId: source.id, targetId: target.id });
  }
  if (isStanding(target)) {
    fixedStrike(ctx, source, target, skill.id, damage);
    if (isStanding(target) && applyPoison(ctx, source, skill, target, 5, level) && poisonPath(source, 'chain_poison')) {
      const next = poolFor(ctx, source, skill).filter(other => other !== target && !poisonOn(other))
        .sort((a, b) => b.attrs.hp - a.attrs.hp || a.slot - b.slot)[0];
      if (next && chance(ctx, source, 'chain_poison', 0.25, next)) applyPoison(ctx, source, skill, next, 5, level);
    }
  }
  let healedCount = 0;
  for (const { ally, injured } of allies) {
    const before = ally.attrs.hp;
    applyHeal(ctx, source, ally, healing * (injured && poisonPath(source, 'triage') ? 1.15 : 1), false, false, false);
    if (ally.attrs.hp > before) healedCount++;
  }
  if (healedCount >= 2 && poisonPath(source, 'rage_heal') && oncePerRound(ctx, source, 'youdu_rage_heal'))
    rage(ctx, source, skill, 8);
}

function insight(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]) {
  const level = skillLevelOf(source, skill.id);
  const duration = level >= 90 ? 6 : level >= 60 ? 5 : 4;
  const base = Math.min(0.12, 0.04 + level * 0.0004);
  const bonus = judge(source, 'eye_guard') ? 0.08 : 0.04;
  targets.forEach((target, index) => apply(ctx, source, target, Status.Insight, duration, base + (index === 0 ? bonus : 0)));
}

function stealth(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit) {
  const level = skillLevelOf(source, skill.id);
  const duration = judge(source, 'deep_veil') && chance(ctx, source, 'deep_veil', 0.25, target) ? 4 : 3;
  if (!apply(ctx, source, target, Status.Stealth, duration, level)) return;
  apply(ctx, source, target, Status.StealthLock, 4);
  if (judge(source, 'veil_heal') && (ctx.currentAction?.paidMpCost ?? 0) > 0)
    applyHeal(ctx, source, target, Math.floor(1.5 * level), false, false, false);
}

function deathLock(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, rounds: number) {
  if ((active(target, Status.SoulSeal)?.remainingRounds ?? 0) > rounds) return false;
  return hostileStatus(ctx, source, skill, target, Status.SoulSeal, rounds);
}

export function youduDispelCandidates(target: Unit, definitions: BattleContext['statusDefs']) {
  return target.statuses.filter(status => {
    const definition = definitions.get(status.id);
    return definition?.category === StatusCategory.Buff && definition.dispellable !== false && !definition.blocksRevive;
  });
}

function dispel(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]) {
  const level = skillLevelOf(source, skill.id);
  const layers = active(source, Status.Emptiness)?.stacks ?? 0;
  const master = judge(source, 'emptiness');
  const voidNode = judge(source, 'void');
  const multiplier = master ? 1 + 0.20 * layers : 1;
  const ordinary = judge(source, 'clarity') ? 0.73 : 0.65;
  let removedTotal = 0;
  const removedByTarget = new Map<Unit, number>();
  for (const target of targets) {
    if (interceptHostileAction(ctx, source, target, skill.id)) continue;
    let count = 0;
    const statuses = youduDispelCandidates(target, ctx.statusDefs)
      .sort((a, b) => a.appliedRound - b.appliedRound || a.id.localeCompare(b.id));
    for (const status of statuses) {
      if (!target.statuses.includes(status)) continue;
      const initial = ctx.statusDefs.get(status.id)?.dispelClass === 'art' ? 0.20 : ordinary;
      if (chance(ctx, source, 'dispel.' + status.id, Math.min(1, initial * multiplier), target)) {
        removeStatus(ctx, target, status.id, StatusRemoveReason.Dispel, status.sourceId, source);
        count++;
      }
    }
    removedTotal += count;
    removedByTarget.set(target, count);
  }
  if ((master || voidNode) && isStanding(source) && removedTotal >= 2 && layers < 5 &&
      oncePerRound(ctx, source, 'youdu_emptiness'))
    apply(ctx, source, source, Status.Emptiness, 1);
  if (judge(source, 'dispel_damage')) {
    for (const [target, count] of removedByTarget) {
      if (isStanding(target)) fixedStrike(ctx, source, target, skill.id, Math.min(3, count) * Math.floor(0.6 * level), DamageOrigin.HookDerived);
    }
  }
  const primary = targets[0];
  if (primary && isStanding(primary) && voidNode && chance(ctx, source, 'void', layers * 0.03, primary))
    deathLock(ctx, source, skill, primary, 3);
}

function soulSeal(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit) {
  const level = skillLevelOf(source, skill.id);
  const poisoned = Boolean(poisonOn(target));
  const exposed = Boolean(active(target, Status.Siphon));
  const locked = deathLock(ctx, source, skill, target, level >= 90 && poisoned ? 6 : 5);
  const pveMonster = target.kind === UnitKind.Npc &&
    !ctx.state.units.some(unit => unit.side !== source.side && unit.kind === UnitKind.Player);
  const hit = resolveStrike(ctx, { source, target, skillId: skill.id, skillLevel: level,
    kind: DamageKind.Spell, coeff: 0.85,
    power: Math.floor(1.2 * level) + (judge(source, 'judge_power') ? Math.floor(0.3 * level) : 0),
    resultFactor: (pveMonster ? 1.5 : 1) *
      (exposed && judge(source, 'marked_strike') || poisoned && poisonPath(source, 'venom_strike') ? 1.15 : 1) });
  if (isStanding(source)) {
    source.flags.skipNextAction = true;
    apply(ctx, source, source, Status.Rest, 1);
  }
  if (hit?.defeated && locked && judge(source, 'judgment_refund')) rage(ctx, source, skill, 20);
  if (level < 120 || !poisoned || !locked || ctx.state.result) return;
  const recipient = poolFor(ctx, source, skill).filter(other => other !== target && poisonOn(other))
    .sort((a, b) => (poisonOn(b)?.remainingRounds ?? 0) - (poisonOn(a)?.remainingRounds ?? 0) || a.slot - b.slot)[0];
  if (recipient && chance(ctx, source, 'transmit', judge(source, 'transmit') ? 0.40 : 0.25, recipient))
    deathLock(ctx, source, skill, recipient, 5);
}

function sacrifice(ctx: BattleContext, source: Unit, target: Unit) {
  apply(ctx, source, source, Status.SacrificeLock, 4);
  apply(ctx, source, target, Status.Sacrifice, 4);
  if (poisonPath(source, 'sacrifice_barrier') && source.attrs.hp < source.attrs.maxHp * 0.35)
    applyBarrier(ctx, source, source, { id: 'youdu.barrier.sacrifice', kind: 'youdu.sacrifice_barrier', name: '返血',
      amount: Math.floor(0.08 * source.attrs.maxHp), duration: 1, expireSameRound: true });
}

export function applyYouduRule(ctx: BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]) {
  if (key === 'youdu.edict') return edict(ctx, source, skill, targets);
  if (key === 'youdu.siphon') return targets.forEach((target, index) => defenseDown(ctx, source, skill, target, index === 0));
  if (key === 'youdu.insight') return insight(ctx, source, skill, targets);
  if (key === 'youdu.dispel') return dispel(ctx, source, skill, targets);
  const target = targets[0];
  if (!target || !isStanding(target)) return;
  if (key === 'youdu.wither') wither(ctx, source, skill, target);
  if (key === 'youdu.stealth') stealth(ctx, source, skill, target);
  if (key === 'youdu.soul_seal') soulSeal(ctx, source, skill, target);
  if (key === 'youdu.soul_chase') apply(ctx, source, target, Status.SoulChase, 1, skillLevelOf(source, skill.id));
  if (key === 'youdu.sacrifice') sacrifice(ctx, source, target);
}

export function bindYouduBattleRules(ctx: BattleContext) {
  ctx.hooks.on(HookName.BeforeSkillEffects, ({ source, skillId }) => {
    if (!source || !active(source, Status.Stealth) || !skillId) return;
    const skill = skillOf(ctx.skills, source, skillId);
    if (skill?.tags.some(tag => tag === SkillTag.Spell || tag === SkillTag.Art))
      removeStatus(ctx, source, Status.Stealth, StatusRemoveReason.Consumed);
  });
  ctx.hooks.on(HookName.AfterDown, ({ target }) => {
    if (!target) return;
    const ward = active(target, Status.SoulChase);
    if (!ward) return;
    removeStatus(ctx, target, ward.id, StatusRemoveReason.Consumed, ward.sourceId);
    const source = casterOf(ctx, ward.sourceId);
    if (!source) return;
    const empowered = judge(source, 'return_hp');
    const hp = Math.min(Math.floor(target.attrs.maxHp * (empowered ? 0.60 : 0.50)), target.level * (empowered ? 45 : 40));
    if (applyRevive(ctx, source, target, hp))
      apply(ctx, source, target, Status.ReturnForce, 8, Math.floor(1.5 * (ward.appliedSkillLevel ?? 0)));
  });
  ctx.hooks.on(HookName.OnHealCalc, event => {
    if (!event.target || event.heal === undefined) return;
    const poison = poisonOn(event.target);
    const owner = poison && casterOf(ctx, poison.sourceId);
    if (owner && poisonPath(owner, 'poison_wound')) event.heal *= 0.90;
  });
  ctx.hooks.on(HookName.OnHitCalc, event => {
    const { source, target, kind, origin } = event;
    if (!source || !target || origin !== DamageOrigin.ActionDirect || event.damage === undefined) return;
    let factor = event.damageResultFactor ?? 1;
    if (poisonPath(target, 'yellow_spring') && poisonOn(source)) factor *= 0.97;
    if (kind !== DamageKind.Physical) {
      event.damageResultFactor = factor;
      return;
    }
    if (active(source, Status.Sacrifice)) factor *= 1.30;
    const eye = active(source, Status.Insight);
    if (eye && target.statuses.some(status => ctx.statusDefs.get(status.id)?.untargetable)) {
      const eyeOwner = casterOf(ctx, eye.sourceId);
      if (eyeOwner && judge(eyeOwner, 'eye_strike')) factor *= 1.08;
    }
    if (poisonPath(source, 'breach') && active(target, Status.Siphon)) factor *= 1.06;
    if (poisonPath(source, 'veil_strike') && active(source, Status.Stealth)) factor *= 1.06;
    const lock = active(target, Status.SoulSeal);
    const judgeOwner = lock && casterOf(ctx, lock.sourceId);
    if (judgeOwner && judge(judgeOwner, 'bound')) factor *= 1.05;
    event.damageResultFactor = factor;
  });
  ctx.hooks.on(HookName.AfterStrike, ({ source, target, kind, origin, skillId, isPrimary }) => {
    if (!source || !target || !isStanding(source) || !isStanding(target) || kind !== DamageKind.Physical ||
        origin !== DamageOrigin.ActionDirect || source.side === target.side) return;
    const poison = poisonOn(target);
    if (isPrimary && poison?.sourceId === source.id && poisonPath(source, 'poison_finisher') &&
        oncePerRound(ctx, source, 'youdu_poison_finisher'))
      fixedStrike(ctx, source, target, skillId, Math.floor(1.4 * source.level), DamageOrigin.HookDerived);
    const action = ctx.currentAction;
    if (poison || !action || action.marks?.youdu_poison_strike || !source.skills.includes(Skill.Wither) ||
        !poisonPath(source, 'poison_strike')) return;
    (action.marks ??= {}).youdu_poison_strike = true;
    const skill = skillOf(ctx.skills, source, Skill.Wither);
    if (skill && chance(ctx, source, 'poison_strike', 0.20, target))
      applyPoison(ctx, source, skill, target, 2, skillLevelOf(source, Skill.Wither));
  });
}
