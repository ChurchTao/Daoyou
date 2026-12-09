import {
  applyEffect,
  applyHeal,
  applyRevive,
  applyStatus,
  canTransferStatus,
  effectiveAttrs,
  healTakenFactor,
  injuredAllyTargets,
  isCleansableStatus,
  isOrdinarySchoolSeal,
  isReviveBlocked,
  isStanding,
  makeEnv,
  passiveSkills,
  recoverableHp,
  removeStatus,
  resolveStatusEffect,
  resolveStrike,
  skillLevelOf,
  spendNonlethalHp,
  transferStatuses,
  type BattleContext,
  type SkillDef,
  type StatusInstance,
  type Unit,
} from '@daoyou/combat-core';
import {
  DamageKind,
  DamageOrigin,
  EffectType,
  EventType,
  HookName,
  StatusCategory,
  StatusHit,
  StatusRemoveReason,
  UnitKind,
} from '@daoyou/combat-core/enums';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-content/equipment/special';
import {
  DALEIYIN_SKILL_ID as Skill,
  DALEIYIN_STATUS_ID as Status,
} from '@daoyou/game-content/sects/daleiyin';

const node = (unit: Unit, key: string) =>
  unit.passives.includes('daleiyin.passive.' + key);
const standingRatio = (unit: Unit) => unit.attrs.hp / recoverableHp(unit);
const active = (unit: Unit, kind: string) =>
  unit.statuses.find((status) => status.kind === kind);
const recoveryBase = (level: number, healing: number) =>
  20 + 2.4 * level + 0.65 * healing;

export function daleiyinNegativeStatuses(
  ctx: Pick<BattleContext, 'state' | 'statusDefs'>,
  target: Unit,
  transfer = false,
) {
  const priority = (status: StatusInstance) => {
    const def = ctx.statusDefs.get(status.id);
    if (
      !def ||
      (!isCleansableStatus(def) && !(transfer && def.transferable)) ||
      def.blocksRevive ||
      def.selfRestriction ||
      def.untilBattleEnd ||
      !ctx.state.units.some(
        (unit) => unit.id === status.sourceId && unit.side !== target.side,
      )
    )
      return -1;
    if (
      isOrdinarySchoolSeal(def) ||
      (transfer && def.transferable && def.isSeal)
    )
      return 0;
    if (def.category === StatusCategory.Debuff) return 1;
    if (def.category === StatusCategory.Dot) return 2;
    return -1;
  };
  return target.statuses
    .map((status) => ({ status, priority: priority(status) }))
    .filter((entry) => entry.priority >= 0)
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.status.appliedRound - b.status.appliedRound ||
        a.status.id.localeCompare(b.status.id) ||
        a.status.sourceId.localeCompare(b.status.sourceId),
    )
    .map((entry) => entry.status);
}

export function daleiyinTransferCandidates(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
) {
  const seen = new Set<string>();
  const candidates: StatusInstance[] = [];
  for (const status of daleiyinNegativeStatuses(ctx, target, true)) {
    if (seen.has(status.kind) || !canTransferStatus(ctx, source, status))
      continue;
    seen.add(status.kind);
    candidates.push(status);
    if (candidates.length === 3) break;
  }
  return candidates;
}

export function daleiyinTargetNote(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  skill: SkillDef,
) {
  if (skill.id !== Skill.Transfer && skill.id !== Skill.Cleanse) return;
  const candidates =
    skill.id === Skill.Transfer
      ? daleiyinTransferCandidates(ctx, source, target)
      : daleiyinNegativeStatuses(ctx, target).slice(0, 1);
  return candidates.length
    ? candidates
        .map((item) => ctx.statusDefs.get(item.id)?.name ?? item.id)
        .join('、')
    : undefined;
}

export function daleiyinTargetEligible(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  skill: SkillDef,
) {
  switch (skill.id) {
    case Skill.Heal:
    case Skill.Rain:
      return (
        injuredAllyTargets(source, [target], ctx.skills, ctx.statusDefs)
          .length > 0
      );
    case Skill.Cleanse:
      return (
        (target.kind === UnitKind.Player ||
          (target.kind === UnitKind.Pet && node(source, 'pet_cleanse'))) &&
        daleiyinNegativeStatuses(ctx, target).length > 0
      );
    case Skill.Transfer:
      return daleiyinTransferCandidates(ctx, source, target).length > 0;
    case Skill.Revive:
      return target.flags.reviveAtRound === undefined;
    case Skill.Ultimate:
      return target.flags.downed
        ? target.flags.reviveAtRound === undefined &&
            !isReviveBlocked(ctx, target) &&
            !passiveSkills(ctx.skills, target).some(
              (passive) => passive.innate?.rejectHpRecovery,
            )
        : injuredAllyTargets(source, [target], ctx.skills, ctx.statusDefs)
            .length > 0;
    default:
      return true;
  }
}

function heal(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  amount: number,
  origin?: DamageOrigin,
) {
  const before = target.attrs.hp;
  applyHeal(
    ctx,
    source,
    target,
    Math.floor(amount),
    false,
    false,
    false,
    origin,
  );
  return target.attrs.hp > before;
}

function status(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  id: string,
  rounds: number,
  value = 0,
) {
  return applyStatus(ctx, target, id, rounds, source.id, {
    env: { source, target, skillLevel: value, targets: 1 },
  });
}

function refundMp(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  amount: number,
) {
  applyEffect(
    ctx,
    source,
    skill,
    { type: EffectType.RestoreMp, power: amount },
    [source],
    makeEnv(source, skill, [source]),
  );
}

function giveRage(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  skill: SkillDef,
  amount: number,
) {
  applyEffect(
    ctx,
    source,
    skill,
    {
      type: EffectType.ModifyResource,
      resourceId: DAO_RAGE_RESOURCE_ID,
      amount,
      affectTarget: true,
    },
    [target],
    makeEnv(source, skill, [target]),
  );
}

function massHeal(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const level = skillLevelOf(source, skill.id);
  const base = recoveryBase(level, effectiveAttrs(source).healPower);
  const count = targets.length;
  const attenuation = count <= 2 ? 1 : count <= 4 ? 0.8 : 0.65;
  let peopleHealed = 0;
  for (const [index, target] of targets.entries()) {
    let amount = base * attenuation;
    if (index === 0 && node(source, 'triage') && standingRatio(target) <= 0.35)
      amount *= 1.15;
    if (count >= 3 && node(source, 'group_heal')) amount *= 1.06;
    if (count <= 2 && node(source, 'small_group')) amount *= 1.12;
    if (target.kind === UnitKind.Pet && node(source, 'pet_heal'))
      amount *= 1.15;
    if (!heal(ctx, source, target, amount)) continue;
    if (target.kind === UnitKind.Player) peopleHealed++;
    if (
      index === 0 &&
      node(source, 'followup_heal') &&
      standingRatio(target) <= 0.35
    )
      heal(ctx, source, target, 0.6 * level, DamageOrigin.HookDerived);
  }
  if (
    peopleHealed >= 3 &&
    node(source, 'group_mana') &&
    source.combatFacts?.daleiyinManaRound !== ctx.state.round
  ) {
    (source.combatFacts ??= {}).daleiyinManaRound = ctx.state.round;
    refundMp(ctx, source, skill, 12);
  }
}

function ringBell(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const level = skillLevelOf(source, skill.id);
  for (const [index, target] of targets.entries()) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const hit = resolveStrike(ctx, {
      source,
      target,
      skillId: skill.id,
      kind: DamageKind.Spell,
      skillLevel: level,
      targetCount: targets.length,
      power: Math.floor(0.8 * level),
      coeff: index ? 0.55 : 0.75,
      isPrimary: index === 0,
    });
    if (index !== 0 || !hit?.hpDamage || !isStanding(target)) continue;
    resolveStatusEffect(
      ctx,
      source,
      target,
      skill,
      {
        type: EffectType.ApplyStatus,
        statusId: node(source, 'bell_suppression')
          ? Status.StrongBell
          : Status.Bell,
        duration: 1,
        hit: StatusHit.Always,
      },
      { source, target, skillLevel: level, targets: targets.length },
    );
  }
}

function guard(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const level = skillLevelOf(source, skill.id);
  const pvp = ctx.state.units.some(
    (unit) => unit.kind === UnitKind.Player && unit.side !== source.side,
  );
  const healing = effectiveAttrs(source).healPower;
  for (const [index, target] of targets.entries()) {
    const defense = target.attrs.physicalDef;
    const buff =
      Math.min(Math.floor(1.6 * level), 20 + Math.floor(0.18 * defense)) +
      (pvp && node(source, 'pvp_guard')
        ? Math.floor((index ? 0.05 : 0.1) * defense)
        : 0);
    const old = active(target, Status.Guard);
    const duration = index === 0 && node(source, 'long_guard') ? 5 : 4;
    const improved = !old || buff > (old.attrMods.physicalDef ?? 0) || duration > old.remainingRounds;
    const result = status(
      ctx,
      source,
      target,
      Status.Guard,
      duration,
      buff,
    );
    if (
      index === 0 &&
      target.kind === UnitKind.Player &&
      improved &&
      result === 'applied' &&
      node(source, 'guard_heal')
    )
      heal(
        ctx,
        source,
        target,
        0.7 * level + 0.2 * healing,
        DamageOrigin.HookDerived,
      );
  }
}

function speed(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const level = skillLevelOf(source, skill.id);
  const enhanced = node(source, 'more_speed');
  for (const target of targets) {
    const base = Math.min(
      Math.floor(0.8 * level),
      12 + Math.floor(0.12 * target.attrs.speed),
    );
    const value = enhanced
      ? Math.min(
          base + Math.floor(0.2 * level),
          12 + Math.floor(0.16 * target.attrs.speed),
        )
      : base;
    const extended =
      node(source, 'long_speed') &&
      active(target, Status.Guard)?.sourceId === source.id;
    status(ctx, source, target, Status.Speed, extended ? 6 : 5, value);
  }
}

function relight(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  target: Unit,
) {
  const level = skillLevelOf(source, skill.id);
  const ratio =
    Math.min(0.32, 0.18 + level / 1000) +
    (node(source, 'revive_health') ? 0.05 : 0);
  if (
    !applyRevive(
      ctx,
      source,
      target,
      Math.floor(target.attrs.maxHp * ratio) * healTakenFactor(target),
    )
  )
    return;
  if (
    status(
      ctx,
      source,
      target,
      node(source, 'deeper_share') ? Status.Share : Status.Revive,
      1,
    ) === 'applied' &&
    node(source, 'relight_heal')
  )
    (target.combatFacts ??= {}).daleiyinRelightHealedRound = 0;
}

function cleanse(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  target: Unit,
) {
  const [removed] = daleiyinNegativeStatuses(ctx, target);
  if (!removed) return;
  removeStatus(
    ctx,
    target,
    removed.id,
    StatusRemoveReason.Dispel,
    removed.sourceId,
    source,
  );
  if (target.statuses.includes(removed)) return;
  const level = skillLevelOf(source, skill.id);
  const cost = Math.max(
    1,
    Math.min(Math.floor(2.5 * level), Math.floor(0.1 * target.attrs.maxHp)),
  );
  spendNonlethalHp(
    ctx,
    target,
    Math.min(target.attrs.hp - 1, cost) *
      (node(source, 'gentle_cleanse') ? 0.5 : 1),
  );
  if (
    node(source, 'seal_ward') &&
    removed.appliedRound === ctx.state.round &&
    isOrdinarySchoolSeal(ctx.statusDefs.get(removed.id))
  ) {
    const success = ctx.rng.chance(0.2);
    ctx.emit({
      type: EventType.ChanceResolved,
      branchId: 'daleiyin.wake.ward',
      sourceId: source.id,
      targetId: target.id,
      chance: 0.2,
      success,
    });
    if (success) status(ctx, source, target, Status.Ward, 2);
  }
}

function ultimate(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  target: Unit,
) {
  const level = skillLevelOf(source, skill.id);
  if (target.flags.downed) {
    if (
      !applyRevive(
        ctx,
        source,
        target,
        recoverableHp(target) * healTakenFactor(target),
      )
    )
      return;
  } else {
    heal(ctx, source, target, recoverableHp(target) - target.attrs.hp);
  }
  if (node(source, 'ultimate_dispel')) {
    const debuff = daleiyinNegativeStatuses(ctx, target).find(
      (item) =>
        ctx.statusDefs.get(item.id)?.category === StatusCategory.Debuff &&
        !ctx.statusDefs.get(item.id)?.isSeal,
    );
    if (debuff)
      removeStatus(
        ctx,
        target,
        debuff.id,
        StatusRemoveReason.Dispel,
        debuff.sourceId,
        source,
      );
  }
  giveRage(
    ctx,
    source,
    target,
    skill,
    level >= 170 ? 60 : level >= 120 ? 40 : 20,
  );
  status(ctx, source, source, Status.Rest, 1);
  source.flags.skipNextAction = true;
}

function shortenCooldown(ctx: BattleContext, unit: Unit, id: string) {
  ctx.afterCommand?.push(() => {
    if (unit.cooldowns?.[id] !== undefined) unit.cooldowns[id]--;
  });
}

function rain(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const base =
    source.attrs.maxHp * 0.2 * (node(source, 'rain_strength') ? 1.1 : 1);
  let healed = 0;
  for (const target of targets) {
    if (
      !heal(
        ctx,
        source,
        target,
        Math.min(base, 40 * target.level) *
          (target.kind === UnitKind.Pet ? 0.75 : 1),
      )
    )
      continue;
    healed++;
    if (target === source && node(source, 'rain_mana'))
      refundMp(ctx, source, skill, 10);
  }
  if (healed >= 4 && node(source, 'rain_cooldown'))
    shortenCooldown(ctx, source, skill.id);
}

function transfer(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  target: Unit,
) {
  const candidates = daleiyinTransferCandidates(ctx, source, target);
  if (!candidates.length) return;
  transferStatuses(ctx, target, source, candidates);
  ctx.emit({
    type: EventType.MechanicTriggered,
    mechanicId: skill.id,
    name: skill.name,
    sourceId: source.id,
    targetId: target.id,
  });
  if (node(source, 'transfer_heal')) {
    const amount = recoveryBase(
      skillLevelOf(source, skill.id),
      effectiveAttrs(source).healPower,
    );
    heal(
      ctx,
      source,
      source,
      candidates.length * Math.floor(0.15 * amount),
      DamageOrigin.HookDerived,
    );
  }
  if (
    node(source, 'transfer_cooldown') &&
    candidates.some((item) => isOrdinarySchoolSeal(ctx.statusDefs.get(item.id)))
  )
    shortenCooldown(ctx, source, skill.id);
  if (node(source, 'transfer_rage') && candidates.length >= 2)
    giveRage(ctx, source, source, skill, 12);
}

export function applyDaleiyinRule(
  ctx: BattleContext,
  id: string,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const target = targets[0];
  switch (id) {
    case Skill.Heal:
      return massHeal(ctx, source, skill, targets);
    case Skill.Bell:
      return ringBell(ctx, source, skill, targets);
    case Skill.Guard:
      return guard(ctx, source, skill, targets);
    case Skill.Speed:
      return speed(ctx, source, skill, targets);
    case Skill.Rain:
      return rain(ctx, source, skill, targets);
    case Skill.Revive:
      if (target) relight(ctx, source, skill, target);
      return;
    case Skill.Cleanse:
      if (target) cleanse(ctx, source, skill, target);
      return;
    case Skill.Ultimate:
      if (target) ultimate(ctx, source, skill, target);
      return;
    case Skill.Transfer:
      if (target) transfer(ctx, source, skill, target);
      return;
  }
}

export function bindDaleiyinBattleRules(ctx: BattleContext) {
  ctx.hooks.on(HookName.OnHitCalc, (hit) => {
    const { source, target } = hit;
    if (
      !source ||
      !target ||
      hit.kind !== DamageKind.Physical ||
      hit.origin !== DamageOrigin.ActionDirect ||
      source.side === target.side
    )
      return;
    const bell = active(source, Status.Bell);
    const suppression = bell?.id === Status.StrongBell ? 0.88 : bell ? 0.92 : 1;
    const protection =
      node(target, 'self_guard') &&
      active(target, Status.Guard)?.sourceId === target.id
        ? 0.94
        : 1;
    hit.damageResultFactor =
      (hit.damageResultFactor ?? 1) * suppression * protection;
  });
  ctx.hooks.on(HookName.AfterDamage, (hit) => {
    const { source, target } = hit;
    if (
      !source ||
      !target ||
      source.side === target.side ||
      hit.origin !== DamageOrigin.ActionDirect ||
      !hit.hpDamage ||
      target.attrs.hp <= 0 ||
      !isStanding(target) ||
      target.combatFacts?.daleiyinRelightHealedRound === ctx.state.round
    )
      return;
    const guard = active(target, Status.Revive);
    const healer =
      guard && ctx.state.units.find((unit) => unit.id === guard.sourceId);
    if (!healer || !isStanding(healer) || !node(healer, 'relight_heal')) return;
    (target.combatFacts ??= {}).daleiyinRelightHealedRound = ctx.state.round;
    heal(
      ctx,
      healer,
      target,
      1.5 * skillLevelOf(healer, Skill.Revive),
      DamageOrigin.HookDerived,
    );
  });
}
