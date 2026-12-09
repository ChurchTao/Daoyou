import {
  applyBarrier, applyEffect, applyStatus, effectiveAttrs, isOrdinarySchoolSeal, isStanding,
  makeEnv, poolFor, removeStatus, resolveStatusEffect, resolveStrike, skillLevelOf, skillOf,
  type BattleContext, type SkillDef, type StatusDef, type Unit,
} from '@daoyou/combat-core';
import {
  DamageKind, DamageOrigin, EffectType, EventType, FormulaFamily, HookName, SealScope, SkillTag,
  StatusCategory, StatusHit, StatusRemoveReason, UnitKind,
} from '@daoyou/combat-core/enums';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-content/equipment/special';
import { JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';

const DIEFENG = 'dao_equipment.skill.diefeng';
const CUILING = 'dao_equipment.skill.cuiling';
const thunderPath = (unit: Unit) => unit.tags.includes('sect.jiujie.thunder');
const learned = (unit: Unit, path: 'law' | 'thunder', node: string) =>
  unit.passives.includes(`jiujie.passive.mobile.${path}.${node}`);
const law = (unit: Unit, node: string) => learned(unit, 'law', node);
const thunder = (unit: Unit, node: string) => learned(unit, 'thunder', node);
const facts = (unit: Unit) => unit.combatFacts ??= {};
const electric = (target: Unit, source: Unit) =>
  target.statuses.find(status => status.id === Status.Electric && status.sourceId === source.id);
const gain = (ctx: BattleContext, unit: Unit, skill: SkillDef, amount: number, resourceId = DAO_RAGE_RESOURCE_ID) =>
  applyEffect(ctx, unit, skill, { type: EffectType.ModifyResource, resourceId, amount }, [], makeEnv(unit, skill, []));

export function jiujieOrdinarySeals(defs: ReadonlyMap<string, StatusDef>, unit: Unit) {
  const rank = (id: string) => {
    const scope = defs.get(id)?.sealScope;
    return scope === SealScope.All ? 0 : scope === SealScope.AttackAndSkills ? 1 : 2;
  };
  return unit.statuses
    .filter(status => isOrdinarySchoolSeal(defs.get(status.id)))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.appliedRound - b.appliedRound || a.id.localeCompare(b.id));
}

export function jiujieDispellableBuffs(defs: ReadonlyMap<string, StatusDef>, unit: Unit) {
  return unit.statuses.filter(status => {
    const def = defs.get(status.id);
    return def?.category === StatusCategory.Buff && def.dispellable !== false &&
      !def.blocksRevive && !def.untilBattleEnd && !def.selfRestriction &&
      !def.id.startsWith('dao_equipment.') && !def.kind.startsWith('dao_equipment.');
  }).sort((a, b) => b.remainingRounds - a.remainingRounds || a.appliedRound - b.appliedRound || a.id.localeCompare(b.id));
}

function mark(ctx: BattleContext, source: Unit, target: Unit, level: number) {
  if (!isStanding(target)) return;
  const previous = electric(target, source);
  if (previous) {
    previous.remainingRounds = 3;
    previous.appliedRound = ctx.state.round;
    previous.appliedSkillLevel = level;
    ctx.emit({ type: EventType.StatusApplied, unitId: target.id, statusId: Status.Electric, duration: 3, sourceId: source.id });
    return;
  }
  applyStatus(ctx, target, Status.Electric, 3, source.id, { env: { source, target, skillLevel: level, targets: 1 } });
}

function extraMarks(ctx: BattleContext, source: Unit, skill: SkillDef, level: number, exclusions: Unit[], count: number) {
  for (const target of poolFor(ctx, source, skill)
    .filter(unit => !exclusions.includes(unit) && !electric(unit, source))
    .sort((a, b) => a.attrs.hp - b.attrs.hp || a.slot - b.slot)
    .slice(0, count)) mark(ctx, source, target, level);
}

function refundMp(ctx: BattleContext, source: Unit, skill: SkillDef) {
  const power = Math.floor((ctx.currentAction?.paidMpCost ?? 0) / 5);
  if (power > 0) applyEffect(ctx, source, skill, { type: EffectType.RestoreMp, power }, [source], makeEnv(source, skill, [source]));
}

function thunderSlash(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, level: number) {
  const state = facts(source);
  const last = facts(target)[`jiujie_slash_round:${source.id}`];
  const consecutive = law(source, '1.2') && last === ctx.state.round - 1 && state.jiujie_slash_round === last;
  const stored = law(source, '2.1') && (state.jiujie_store_until ?? 0) >= ctx.state.round;
  const echo = law(source, '2.2') && (state.jiujie_echo_until ?? 0) >= ctx.state.round;
  const bonus = (stored ? 0.08 : 0) + (law(source, '1.3') && target.attrs.hp < source.attrs.hp ? 0.05 : 0);
  const defenseIgnore = Math.min(0.20, (level >= 30 ? 0.10 : 0.06) + (consecutive ? 0.04 : 0) +
    (echo ? 0.05 : 0) + (law(source, '6.3') ? 0.04 : 0));
  state.jiujie_slash_round = ctx.state.round;
  facts(target)[`jiujie_slash_round:${source.id}`] = ctx.state.round;
  if (stored) state.jiujie_store_until = 0;
  if (echo) state.jiujie_echo_until = 0;
  const hit = resolveStrike(ctx, {
    source, target, skillId: skill.id, skillLevel: level, kind: DamageKind.Physical, power: level,
    coeff: 1, resultFactor: 1 + bonus, defenseIgnore, checkHit: true,
    ...(law(source, '3.3') ? { critMultiplier: ctx.rules.formulas.critMultiplier + 0.15 } : {}),
  });
  if (hit?.defeated && target.kind === UnitKind.Player && law(source, '5.3') && state.jiujie_kill_rage_round !== ctx.state.round) {
    state.jiujie_kill_rage_round = ctx.state.round;
    gain(ctx, source, skill, 10);
  }
}

function physicalGroup(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[], level: number, ultimate: boolean) {
  const terminal = ultimate && law(source, '7.2');
  const state = facts(source);
  const stored = !ultimate && law(source, '2.1') && (state.jiujie_store_until ?? 0) >= ctx.state.round;
  if (stored) state.jiujie_store_until = 0;
  let broke = false;
  for (const [index, target] of targets.entries()) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const primary = index === 0;
    let factor = ultimate ? [1.50, 0.90, terminal && broke ? 0.90 : 0.60][index]
      : primary ? 1 : broke && law(source, '6.1') ? 0.85 : index === 1 || broke ? 0.75 : 0.50;
    if (!ultimate) {
      const bonus = (stored ? 0.08 : 0) +
        (law(source, '1.1') && effectiveAttrs(source).speed > effectiveAttrs(target).speed ? 0.06 : 0) +
        (primary && law(source, '3.1') ? 0.06 : 0) +
        (target.kind === UnitKind.Pet && law(source, '3.2') ? 0.08 : 0);
      factor *= 1 + Math.min(0.20, bonus);
    }
    const hit = resolveStrike(ctx, {
      source, target, skillId: skill.id, skillLevel: level, kind: DamageKind.Physical,
      power: level, coeff: 1, resultFactor: factor, checkHit: true, isPrimary: primary,
      defenseIgnore: primary && terminal ? 0.15 + (law(source, '6.3') ? 0.04 : 0) : 0,
    });
    if (primary && hit?.defeated) {
      broke = true;
      if (!ultimate && law(source, '5.1')) refundMp(ctx, source, skill);
    }
  }
}

function spellGroup(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[], level: number, ultimate: boolean) {
  const state = facts(source);
  const first = !ultimate && !state.jiujie_storm_cast;
  const scale = ultimate ? 0.70 : (10 - targets.length) / 10;
  if (!ultimate) {
    if (state.jiujie_storm_round !== ctx.state.round) {
      state.jiujie_storm_streak = state.jiujie_storm_round === ctx.state.round - 1 ? (state.jiujie_storm_streak ?? 0) + 1 : 1;
      state.jiujie_storm_round = ctx.state.round;
    }
    state.jiujie_storm_cast = 1;
  }
  const contacted: Unit[] = [];
  for (const [index, target] of targets.entries()) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const primary = index === 0;
    const initialMark = ctx.currentAction?.initialOwnedStatusKindsByTarget?.[target.id]?.includes(Status.Electric);
    const bonus = ultimate ? 0 :
      (primary && thunder(source, '1.1') ? 0.06 : 0) +
      (!primary && thunder(source, '2.1') ? 0.06 : 0) +
      (primary && initialMark && thunder(source, '6.3') ? 0.08 : 0);
    const hit = resolveStrike(ctx, {
      source, target, skillId: skill.id, skillLevel: level, kind: DamageKind.Spell,
      coeff: scale, power: 0.70 * level, postSplashPower: 0.40 * level, isPrimary: primary,
      resultFactor: ultimate ? [1.60, 1.20, 1.00][index] : 1 + Math.min(0.20, bonus),
      resultAddBeforeMitigation: !ultimate && target.kind === UnitKind.Pet && thunder(source, '3.1')
        ? Math.floor(35 * source.level / 100) : 0,
    });
    if (hit) {
      contacted.push(target);
      if (!ultimate || (hit.hpDamage > 0 && thunder(source, '4.1'))) mark(ctx, source, target, level);
    }
  }
  if (first && thunder(source, '1.2') && !ctx.state.result) extraMarks(ctx, source, skill, level, contacted, 1);
}

function absorb(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, level: number) {
  const owned = electric(target, source);
  let dispelled = false;
  const hit = resolveStrike(ctx, {
    source, target, skillId: skill.id, skillLevel: level, kind: DamageKind.Spell, coeff: 1, power: 1.80 * level,
    resultFactor: owned ? thunder(source, '5.2') ? 1.18 : 1.12 : 1,
    beforeSpellImpact: owned ? () => {
      removeStatus(ctx, target, owned.id, StatusRemoveReason.Consumed, source.id, source);
      const buff = jiujieDispellableBuffs(ctx.statusDefs, target)[0];
      if (buff) {
        removeStatus(ctx, target, buff.id, StatusRemoveReason.Dispel, buff.sourceId, source);
        dispelled = true;
      }
    } : undefined,
  });
  if (dispelled && thunder(source, '6.2')) refundMp(ctx, source, skill);
  if (owned && hit?.defeated && thunder(source, '7.2') && !ctx.state.result)
    extraMarks(ctx, source, skill, level, [target], 2);
}

export function jiujieWardAmount(source: Unit, level: number): number {
  return (9 + (law(source, '4.1') || thunder(source, '3.3') ? 2 : 0)) * level;
}

function ward(ctx: BattleContext, source: Unit, level: number) {
  const amount = jiujieWardAmount(source, level);
  const previous = source.statuses.find(status => status.id === Status.Ward && status.sourceId === source.id);
  if (previous) {
    previous.appliedRound = ctx.state.round;
    previous.remainingRounds = 3;
  } else if (applyStatus(ctx, source, Status.Ward, 3, source.id) !== 'applied') return;
  applyBarrier(ctx, source, source, {
    id: Status.Ward, kind: Status.Ward, name: '天罡护体', amount, duration: 3,
    linkedStatusId: Status.Ward, damageKinds: [DamageKind.Spell],
  });
  facts(source).jiujie_ward_cast = 1;
}

function cleanse(ctx: BattleContext, source: Unit, target: Unit) {
  const seal = jiujieOrdinarySeals(ctx.statusDefs, target)[0];
  if (!seal) return false;
  removeStatus(ctx, target, seal.id, StatusRemoveReason.Dispel, seal.sourceId, source);
  return true;
}

function fiveThunder(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, level: number) {
  const power = Math.min(Math.floor(target.attrs.hp / 10), 15 * level);
  if (power <= 0) return;
  const hit = resolveStrike(ctx, {
    source, target, skillId: skill.id, skillLevel: level, kind: DamageKind.Fixed,
    formula: FormulaFamily.Fixed, coeff: 1, power, cannotKill: true, percentageDamage: true,
  });
  if (hit?.hpDamage && thunder(source, '3.2'))
    applyEffect(ctx, source, skill, { type: EffectType.DamageMp, power: Math.min(Math.floor(target.attrs.mp / 20), Math.floor(level / 2)) },
      [target], makeEnv(source, skill, [target]));
}

export function applyJiujieRule(ctx: BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]) {
  const target = targets[0];
  if (!target) return;
  const level = skillLevelOf(source, skill.id);
  switch (key) {
    case 'jiujie.thunder_slash': thunderSlash(ctx, source, skill, target, level); break;
    case 'jiujie.sweep_1': physicalGroup(ctx, source, skill, targets, level, false); break;
    case 'jiujie.thunderstorm': spellGroup(ctx, source, skill, targets, level, false); break;
    case 'jiujie.absorb': absorb(ctx, source, skill, target, level); break;
    case 'jiujie.divine_guardian': ward(ctx, source, level); break;
    case 'jiujie.calm':
      if (!cleanse(ctx, source, target)) applyStatus(ctx, target, Status.CalmGuard, 2, source.id);
      break;
    case 'jiujie.suppress':
      resolveStatusEffect(ctx, source, target, skill,
        { type: EffectType.ApplyStatus, statusId: Status.Suppress, duration: 2, hit: StatusHit.Seal }, makeEnv(source, skill, targets));
      break;
    case 'jiujie.five_thunder': fiveThunder(ctx, source, skill, target, level); break;
    case 'jiujie.tribulation': {
      const state = facts(source);
      if (ctx.currentAction?.paidHpCost) state.jiujie_paid_hp = 1;
      if (ctx.currentAction?.paidBarrierId === Status.Ward && thunder(source, '4.3') && !state.jiujie_ward_rage) {
        state.jiujie_ward_rage = 1;
        gain(ctx, source, skill, 15);
      }
      if (thunderPath(source)) spellGroup(ctx, source, skill, targets, level, true);
      else physicalGroup(ctx, source, skill, targets, level, true);
      break;
    }
  }
}

export function bindJiujieBattleRules(ctx: BattleContext) {
  ctx.hooks.on(HookName.AfterActionWindow, ({ source, cancelled }) => {
    if (source && !cancelled) removeStatus(ctx, source, Status.Suppress, StatusRemoveReason.Consumed);
  });
  ctx.hooks.on(HookName.AfterAction, ({ source, skillId, origin }) => {
    if (!source || !skillId || origin !== DamageOrigin.ActionDirect || ctx.currentAction?.failed) return;
    if (law(source, '2.1') && skillOf(ctx.skills, source, skillId)?.tags.includes(SkillTag.Art))
      facts(source).jiujie_store_until = ctx.state.round + 2;
    if (law(source, '2.2') && (skillId === DIEFENG || skillId === CUILING))
      facts(source).jiujie_echo_until = ctx.state.round + 2;
  });
  ctx.hooks.on(HookName.OnHitCalc, event => {
    const { source, skillId, origin } = event;
    if (!source || origin !== DamageOrigin.ActionDirect) return;
    if (skillId === CUILING && law(source, '2.3'))
      event.damageResultFactor = (event.damageResultFactor ?? 1) * 1.10;
    if (source.kind === UnitKind.Pet && ctx.currentAction?.marks?.jiujieResonance)
      event.damageResultFactor = (event.damageResultFactor ?? 1) * 1.08;
  });
  ctx.hooks.on(HookName.BeforeSkillEffects, ({ source, skillId }) => {
    if (source?.kind !== UnitKind.Pet || (skillId !== 'beast.thunder' && skillId !== 'beast.thunderstorm') || !ctx.currentAction) return;
    const owner = ctx.state.units.find(unit => unit.id === source.ownerId);
    if (!owner || !thunder(owner, '5.1') || facts(owner).jiujie_pet_round === ctx.state.round) return;
    facts(owner).jiujie_pet_round = ctx.state.round;
    (ctx.currentAction.marks ??= {}).jiujieResonance = true;
  });
  ctx.hooks.on(HookName.OnHpDamage, ({ source, target, hpDamage }) => {
    if (!source || !target || source.side === target.side || !hpDamage || !(law(target, '4.2') || thunder(target, '4.2'))) return;
    const state = facts(target);
    if (state.jiujie_suxing) return;
    if (state.jiujie_damage_round !== ctx.state.round) {
      state.jiujie_damage_round = ctx.state.round;
      state.jiujie_damage = 0;
    }
    state.jiujie_damage = (state.jiujie_damage ?? 0) + hpDamage;
  });
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    for (const target of ctx.state.units) {
      const state = target.combatFacts;
      if (!state || state.jiujie_suxing || !isStanding(target) || state.jiujie_damage_round !== ctx.state.round ||
          (state.jiujie_damage ?? 0) * 10 < effectiveAttrs(target).maxHp * 3) continue;
      if (cleanse(ctx, target, target)) {
        state.jiujie_suxing = 1;
        ctx.emit({ type: EventType.MechanicTriggered, mechanicId: 'jiujie.suxing', name: '苏醒', sourceId: target.id, targetId: target.id });
      }
    }
  });
}
