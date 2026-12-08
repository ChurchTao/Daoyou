import {
  applyEffect, applyHeal, applyHpRestore, applyStatus, effectiveAttrs, effectiveSpeed,
  isStanding, makeEnv, passiveSkills, removeStatus, resolveStatusEffect, resolveStrike,
  resourceOf, skillLevelOf, skillOf, type BattleContext, type HookContext, type SkillDef, type Unit,
} from '@daoyou/combat-core';
import { DamageKind, DamageOrigin, EffectType, EventType, HookName, StatusHit, StatusRemoveReason, UnitKind } from '@daoyou/combat-core/enums';
import { BEAST_SKILL_FAMILIES } from '@daoyou/game-content/beasts';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import { XIAOYUE_GATHER_PASSIVE_ID, XIAOYUE_SKILL_ID as SKILL, XIAOYUE_STATUS_ID as STATUS } from '@daoyou/game-content/sects/xiaoyue';

export const XIAOYUE_INHERITABLE_PASSIVES = [
  'beast.critical', 'beast.divine-revival', 'beast.fortune', 'beast.lifesteal',
  'beast.meditation', 'beast.parry', 'beast.poison', 'beast.regeneration',
  'beast.sneak-attack', 'beast.spell-resistance',
] as const;
const inheritLimit = 5;
const ordinary = new Map<string, string>(XIAOYUE_INHERITABLE_PASSIVES.flatMap(id => {
  const family = BEAST_SKILL_FAMILIES.find(entry => entry.normal === id);
  return family ? [[id, id], [family.advanced, id]] : [[id, id]];
}));
const inheritedKey = (id: string) => 'xiaoyue_inherited:' + id;
const active = (unit: Unit, id: string) => unit.statuses.find(status => status.id === id);
const has = (unit: Unit, node: string) => unit.passives.includes('xiaoyue.passive.mobile.' + node);
const facts = (unit: Unit) => unit.combatFacts ??= {};
const practitioner = (unit: Unit) => unit.skills.includes(SKILL.Transform);
const petOf = (ctx: BattleContext, unit: Unit) =>
  ctx.state.units.find(pet => pet.kind === UnitKind.Pet && pet.ownerId === unit.id && isStanding(pet));

export function xiaoyuePassiveHooks(unit: Unit): readonly string[] {
  return unit.skills.includes(SKILL.BeastUnion) || unit.passives.includes(XIAOYUE_GATHER_PASSIVE_ID) ? XIAOYUE_INHERITABLE_PASSIVES : [];
}

function chance(ctx: BattleContext, unit: Unit, key: string, probability: number, target?: Unit): boolean {
  const success = ctx.rng.chance(probability);
  ctx.emit({ type: EventType.ChanceResolved, branchId: 'xiaoyue.' + key,
    sourceId: unit.id, targetId: target?.id, chance: probability, success });
  return success;
}

function oncePerRound(ctx: BattleContext, unit: Unit, key: string): boolean {
  const fact = 'xiaoyue_round:' + key;
  if (facts(unit)[fact] === ctx.state.round) return false;
  facts(unit)[fact] = ctx.state.round;
  return true;
}

function teamCount(ctx: BattleContext, unit: Unit): number {
  return ctx.state.units.filter(other =>
    other.side === unit.side && other.kind === UnitKind.Player &&
    (other.tags.includes('sect.xiaoyue') || practitioner(other))).length;
}

function form(ctx: BattleContext, unit: Unit, duration: number): void {
  const current = active(unit, STATUS.Transform);
  if (current) {
    current.remainingRounds = Math.min(10, duration);
    ctx.emit({ type: EventType.StatusApplied, unitId: unit.id, statusId: current.id, duration: current.remainingRounds });
  } else applyStatus(ctx, unit, STATUS.Transform, Math.min(10, duration), unit.id);
}

function extendForm(ctx: BattleContext, unit: Unit, amount = 1): void {
  const current = active(unit, STATUS.Transform);
  if (current && current.remainingRounds < 10) form(ctx, unit, current.remainingRounds + amount);
}

function alterRage(ctx: BattleContext, unit: Unit, next: (current: number) => number, owner = unit): void {
  const resource = resourceOf(unit, RAGE);
  if (!resource) return;
  const before = resource.current;
  resource.current = Math.min(resource.max ?? Infinity, Math.max(0, next(before)));
  if (resource.current !== before) {
    ctx.emit({ type: EventType.ResourceChanged, sourceId: owner.id, unitId: unit.id,
      resourceId: RAGE, before, after: resource.current });
  }
}

function inherited(unit: Unit): string[] {
  return XIAOYUE_INHERITABLE_PASSIVES.filter(id => Boolean(unit.combatFacts?.[inheritedKey(id)]));
}

function candidates(ctx: BattleContext, unit: Unit, pet: Unit): string[] {
  const known = new Set(unit.passives.map(id => ordinary.get(id)));
  const available = new Set(passiveSkills(ctx.skills, pet).map(skill => ordinary.get(skill.id)));
  return XIAOYUE_INHERITABLE_PASSIVES.filter(id => available.has(id) && !known.has(id));
}

function grant(ctx: BattleContext, unit: Unit, id: string, pet: Unit): void {
  const skill = skillOf(ctx.skills, unit, id);
  if (!skill) return;
  facts(unit)[inheritedKey(id)] = 1;
  unit.passives.push(id);
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: id, name: '继承·' + skill.name, sourceId: unit.id, targetId: pet.id });
}

function lose(ctx: BattleContext, unit: Unit, id: string): void {
  delete facts(unit)[inheritedKey(id)];
  unit.passives = unit.passives.filter(passive => passive !== id);
  const skill = skillOf(ctx.skills, unit, id);
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: id, name: '失去·' + (skill?.name ?? id), sourceId: unit.id });
}

function union(ctx: BattleContext, unit: Unit): void {
  const pet = petOf(ctx, unit);
  if (!pet) return;
  facts(unit).xiaoyue_union_attack = Math.floor(effectiveAttrs(pet).physicalAtk * 0.05);
  if (applyStatus(ctx, unit, STATUS.Union, 9, unit.id) !== 'applied') return;
  const successful = candidates(ctx, unit, pet).filter(id => chance(ctx, unit, 'union.' + id, 0.60, pet));
  while (successful.length > inheritLimit) successful.splice(Math.floor(ctx.rng.next() * successful.length), 1);
  for (const id of successful) grant(ctx, unit, id, pet);
}

export function applyXiaoyueRule(ctx: BattleContext, key: string, unit: Unit, skill: SkillDef, targets: Unit[]): void {
  if (!isStanding(unit)) return;
  switch (key) {
    case 'xiaoyue.transform': {
      const desired = has(unit, 'renew') ? Math.min(10, (facts(unit).xiaoyue_last_form ?? 6) + 1) : 6;
      facts(unit).xiaoyue_last_form = desired;
      form(ctx, unit, Math.max(desired, active(unit, STATUS.Transform)?.remainingRounds ?? 0));
      break;
    }
    case 'xiaoyue.demon_unbound': {
      const extra = has(unit, 'dark_sky') && chance(ctx, unit, 'dark_sky', 0.30) ? 1 : 0;
      form(ctx, unit, (active(unit, STATUS.Transform)?.remainingRounds ?? 0) + 4 + extra);
      facts(unit).xiaoyue_unbound_def = Math.floor((effectiveAttrs(unit).physicalDef -
        (active(unit, STATUS.Unbound)?.attrMods.physicalDef ?? 0)) * 0.10);
      applyStatus(ctx, unit, STATUS.Unbound, 1, unit.id);
      break;
    }
    case 'xiaoyue.self_slow':
      facts(unit).xiaoyue_slow = Math.floor((effectiveSpeed(unit) - (active(unit, STATUS.Slow)?.attrMods.speed ?? 0)) * 0.50);
      applyStatus(ctx, unit, STATUS.Slow, 3, unit.id);
      break;
    case 'xiaoyue.mana_breath': {
      const target = targets[0];
      if (!target) break;
      const current = active(target, STATUS.Breath);
      const amount = 20 + Math.floor(skillLevelOf(unit, skill.id) / 2) +
        (has(unit, 'breath_mana') ? Math.floor(skillLevelOf(unit, skill.id) / 4) : 0);
      if (applyStatus(ctx, target, STATUS.Breath, 4, unit.id) === 'applied') {
        facts(target).xiaoyue_breath_mana = Math.max(current ? (facts(target).xiaoyue_breath_mana ?? 0) : 0, amount);
      }
      facts(unit).xiaoyue_breath_round = ctx.state.round;
      break;
    }
    case 'xiaoyue.beast_union':
      union(ctx, unit);
      break;
  }
}

export function xiaoyueProtector(ctx: BattleContext, target: Unit): Unit | undefined {
  if (!has(target, 'protect') && !has(target, 'protect_bond')) return;
  const pet = petOf(ctx, target);
  if (pet && oncePerRound(ctx, target, 'protect') && chance(ctx, target, 'protect', 0.15, pet)) return pet;
}

function roundStart(ctx: BattleContext, units: Unit[]): void {
  for (const unit of units) {
    if (!isStanding(unit)) continue;
    if (ctx.state.round === 1) {
      form(ctx, unit, 6);
      if (has(unit, 'sole_resist') && teamCount(ctx, unit) === 1)
        unit.attrs.sealResist += Math.floor(unit.level * 0.30);
    }
    if (has(unit, 'fury_wing') && !unit.flags.skipNextAction &&
        active(unit, STATUS.Transform)?.remainingRounds === 1 && chance(ctx, unit, 'fury_wing', 0.15)) {
      applyStatus(ctx, unit, STATUS.FuryWing, 1, unit.id);
    }
  }
}

function roundEnd(ctx: BattleContext): void {
  for (const unit of ctx.state.units) {
    if (!isStanding(unit)) continue;
    const transform = active(unit, STATUS.Transform);
    if (transform && unit.combatFacts?.xiaoyue_breath_round === ctx.state.round) transform.remainingRounds += 1;
    const breath = active(unit, STATUS.Breath);
    if (!breath) continue;
    const source = ctx.state.units.find(unit => unit.id === breath.sourceId);
    const skill = source && skillOf(ctx.skills, source, SKILL.ManaBreath);
    if (!source || !skill) continue;
    applyEffect(ctx, source, skill, { type: EffectType.RestoreMp, power: unit.combatFacts?.xiaoyue_breath_mana ?? 0 },
      [unit], makeEnv(source, skill, [unit]));
    if (unit.kind === UnitKind.Player) alterRage(ctx, unit, value => value + 5, source);
  }
}

function down(ctx: BattleContext, unit: Unit): void {
  alterRage(ctx, unit, value => active(unit, STATUS.Transform) ? Math.floor(value * 0.30) : 0);
  const raid = active(unit, STATUS.Raid);
  if (raid) {
    raid.stacks = Math.floor(raid.stacks / 2);
    if (!raid.stacks) removeStatus(ctx, unit, STATUS.Raid, StatusRemoveReason.Downed);
  }
  const learned = inherited(unit);
  if (learned.length && chance(ctx, unit, 'inherit_loss', has(unit, 'gather') ? 0.70 : 0.60))
    lose(ctx, unit, learned[Math.floor(ctx.rng.next() * learned.length)]!);
}

function afterStrike(ctx: BattleContext, event: HookContext): void {
  const { source, target, skillId, crit, hpDamage = 0, unprotectedDamage = 0 } = event;
  const action = ctx.currentAction;
  if (!source || !target || !action || action.sourceId !== source.id || !practitioner(source) ||
      event.kind !== DamageKind.Physical || event.origin !== DamageOrigin.ActionDirect ||
      ctx.invokingAttackSkills || ctx.invokedSkillDepth || !isStanding(source)) return;
  if (crit && unprotectedDamage > 0) action.physicalCrit = true;
  if (skillId === SKILL.ElephantSeal && isStanding(target) && unprotectedDamage > 0) {
    const skill = skillOf(ctx.skills, source, skillId)!;
    resolveStatusEffect(ctx, source, target, skill,
      { type: EffectType.ApplyStatus, statusId: STATUS.Seal, duration: 2, hit: StatusHit.Seal },
      makeEnv(source, skill, [target]), { forceSeal: true, checkImmunityBeforeRoll: true });
  }
  if (skillId === SKILL.LionStrike && unprotectedDamage > 0) (action.marks ??= {}).xiaoyueLionHit = true;
  if (has(source, 'drain') && hpDamage > 0 && !action.marks?.xiaoyueDrain) {
    (action.marks ??= {}).xiaoyueDrain = true;
    // The native 25% lifesteal already resolved in this strike's AfterHit.
    const lifesteal = inherited(source).includes('beast.lifesteal') &&
      !passiveSkills(ctx.skills, target).some(skill => skill.innate?.delayedRevivalRounds);
    if (chance(ctx, source, 'drain', 0.20, target) && !lifesteal)
      applyHpRestore(ctx, source, source, Math.floor(hpDamage * 0.15));
  }
}

function settleKills(ctx: BattleContext, source: Unit, targetIds: string[], skillId: string): void {
  if (!targetIds.length) return;
  if (has(source, 'hunt') && oncePerRound(ctx, source, 'hunt')) applyStatus(ctx, source, STATUS.Hunt, 1, source.id);
  if (has(source, 'raid') && oncePerRound(ctx, source, 'raid')) applyStatus(ctx, source, STATUS.Raid, 1, source.id);
  for (const id of targetIds) {
    const pet = ctx.state.units.find(unit => unit.id === id && unit.kind === UnitKind.Pet && unit.side !== source.side);
    if (!pet) continue;
    if (has(source, 'pet_drain') && oncePerRound(ctx, source, 'pet_drain'))
      applyHpRestore(ctx, source, source, Math.floor(Math.min(pet.attrs.maxHp * 0.10, 5 * source.level)));
    if (!has(source, 'gather') || (skillId !== SKILL.LionStrike && skillId !== SKILL.ChainStrike) ||
        inherited(source).length >= inheritLimit) continue;
    const options = candidates(ctx, source, pet);
    if (options.length && chance(ctx, source, 'gather', 0.80, pet))
      grant(ctx, source, options[Math.floor(ctx.rng.next() * options.length)]!, pet);
  }
}

function afterAction(ctx: BattleContext, { source, target, skillId }: HookContext): void {
  const action = ctx.currentAction;
  if (!source || !skillId || !action || action.failed || !practitioner(source) ||
      !isStanding(source) || ctx.invokingAttackSkills || ctx.invokedSkillDepth) return;
  const kills = action.directPhysicalKills ?? [];
  const primaryKill = target !== undefined && kills.includes(target.id);
  const primarySkill = skillId === SKILL.LionStrike || skillId === SKILL.ChainStrike;
  if (primarySkill && has(source, 'gather')) applyStatus(ctx, source, STATUS.Gather, 5, source.id);

  if (skillId === SKILL.ChainStrike) {
    const transform = active(source, STATUS.Transform);
    if (transform && !has(source, 'preserve')) removeStatus(ctx, source, STATUS.Transform, StatusRemoveReason.Consumed);
    else if (transform && !primaryKill) {
      if (transform.remainingRounds <= 3) removeStatus(ctx, source, STATUS.Transform, StatusRemoveReason.Consumed);
      else form(ctx, source, transform.remainingRounds - 3);
    }
    if (has(source, 'chain_heal') && !primaryKill &&
        action.physicalStrikeAttempts === (skillLevelOf(source, skillId) >= 60 ? 6 : 5))
      applyHpRestore(ctx, source, source, Math.floor(source.level / 2));
  }
  if (skillId === SKILL.EagleStrike) {
    removeStatus(ctx, source, STATUS.Gather, StatusRemoveReason.Consumed);
    removeStatus(ctx, source, STATUS.FuryWing, StatusRemoveReason.Consumed);
    if (has(source, 'long_sky') && action.physicalCrit && active(source, STATUS.Transform) && chance(ctx, source, 'long_sky', 0.30))
      extendForm(ctx, source);
  }
  if (skillId === SKILL.RageEagle) {
    if (has(source, 'rage_return') && active(source, STATUS.Breath)) alterRage(ctx, source, value => value + 30);
    if (has(source, 'greed') && kills.length && active(source, STATUS.Transform) && chance(ctx, source, 'greed', 0.30))
      extendForm(ctx, source);
  }
  if (skillId === SKILL.LionStrike && target) {
    if (primaryKill && has(source, 'lion_kill')) extendForm(ctx, source);
    if (action.marks?.xiaoyueLionHit && isStanding(target) && has(source, 'lion_follow') &&
        oncePerRound(ctx, source, 'lion_follow') && chance(ctx, source, 'lion_follow', 0.40, target)) {
      const level = skillLevelOf(source, skillId);
      resolveStrike(ctx, { source, target, coeff: 1, attackFactor: 1.15, power: 0, attackAdd: level +
        (has(source, 'lion_power') ? Math.floor(1.5 * source.level) : 0),
        kind: DamageKind.Physical, skillId, skillLevel: level, resultFactor: 0.30,
        checkHit: true, origin: DamageOrigin.HookDerived });
    }
  }
  if (action.physicalCrit) removeStatus(ctx, source, STATUS.Unbound, StatusRemoveReason.Consumed);
  settleKills(ctx, source, kills, skillId);
}

export function bindXiaoyueBattleRules(ctx: BattleContext): void {
  const units = ctx.state.units.filter(practitioner);
  if (!units.length) return;
  const petRolls = new WeakMap<NonNullable<BattleContext['currentAction']>, boolean>();
  ctx.hooks.on(HookName.OnRoundStart, () => roundStart(ctx, units));
  ctx.hooks.on(HookName.OnRoundEnd, () => roundEnd(ctx));
  ctx.hooks.on(HookName.OnBeforeDown, ({ target }) => { if (target && practitioner(target)) down(ctx, target); });
  ctx.hooks.on(HookName.OnDeath, ({ target }) => {
    if (target?.kind !== UnitKind.Pet) return;
    for (const unit of units) {
      if (isStanding(unit) && has(unit, 'wild') && oncePerRound(ctx, unit, 'wild'))
        applyStatus(ctx, unit, STATUS.Wild, 1, unit.id);
    }
  });
  ctx.hooks.on(HookName.OnStatusRemoved, ({ target, removedStatusId }) => {
    if (!target) return;
    if (removedStatusId === STATUS.Transform) removeStatus(ctx, target, STATUS.Unbound, StatusRemoveReason.Consumed);
    if (removedStatusId === STATUS.Union) for (const id of inherited(target)) lose(ctx, target, id);
  });
  ctx.hooks.on(HookName.AfterStrike, event => afterStrike(ctx, event));
  ctx.hooks.on(HookName.AfterAction, event => afterAction(ctx, event));
  ctx.hooks.on(HookName.AfterHeal, ({ target, heal, origin }) => {
    if (!target || !heal || origin === DamageOrigin.HookDerived || !has(target, 'pet_heal')) return;
    const pet = petOf(ctx, target);
    if (pet && pet.attrs.hp < pet.attrs.maxHp && oncePerRound(ctx, target, 'pet_heal') &&
        chance(ctx, target, 'pet_heal', 0.30, pet))
      applyHeal(ctx, target, pet, heal, false, true, false, DamageOrigin.HookDerived);
  });
  ctx.hooks.on(HookName.OnHitCalc, event => {
    const { source, target, skillId, origin, kind } = event;
    const action = ctx.currentAction;
    if (!source || !target || origin !== DamageOrigin.ActionDirect || event.percentageDamage) return;
    let damage = event.damage ?? 0;
    if (skillId === SKILL.EagleStrike && action?.sourceId === source.id) {
      if (has(source, 'soul') && action.targetIds.length < 6)
        damage *= 1 + Math.max(0, 0.08 - 0.02 * Math.max(0, teamCount(ctx, source) - 1));
      damage *= 1 + 0.12 * (active(source, STATUS.Gather)?.stacks ?? 0);
    }
    if (kind === DamageKind.Spell && source.kind === UnitKind.Pet && has(target, 'cloudguard')) damage *= 0.92;
    if (kind === DamageKind.Physical && source.kind === UnitKind.Player && has(target, 'reject')) damage *= 0.95;
    if (kind === DamageKind.Physical && source.kind === UnitKind.Pet && action?.sourceId === source.id) {
      const owner = units.find(unit => source.ownerId === unit.id && isStanding(unit) && has(unit, 'pet_strike'));
      if (owner) {
        if (!petRolls.has(action)) petRolls.set(action, oncePerRound(ctx, source, 'pet_strike') && chance(ctx, owner, 'pet_strike', 0.25, source));
        if (petRolls.get(action)) damage *= 1.10;
      }
    }
    event.damage = damage;
  });
}
