import {
  absorbBarriers,
  applyBarrier,
  applyEffect,
  applyHeal,
  applyStatus,
  effectiveAttrs,
  effectiveSpeed,
  healTakenFactor,
  injuredAllyTargets,
  isStanding,
  makeEnv,
  passiveSkills,
  recoverableHp,
  removeStatus,
  resolveStatusEffect,
  resolveStrike,
  resourceOf,
  selectableAllyTargets,
  skillLevelOf,
  type BattleContext,
  type SkillDef,
  type Unit,
} from '@daoyou/combat-core';
import {
  DamageKind,
  DamageOrigin,
  EventType,
  HookName,
  StatusRemoveReason,
  UnitKind,
} from '@daoyou/combat-core/enums';
import { sealBlocks } from '@daoyou/combat-core/seal';
import {
  TIANYAN_FACT as Fact,
  TIANYAN_SKILL_ID as Skill,
  TIANYAN_STATUS_ID as Status,
  TIANYAN_ORDINARY,
  tianyanElementOf,
  tianyanMarkId,
  tianyanMarkOf,
  tianyanNodePassive,
  tianyanReactionOf,
  tianyanUltimateForm,
  type TianyanElement,
} from '@daoyou/game-content/sects/tianyan';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-domain/equipment';

const facts = (unit: Unit) => (unit.combatFacts ??= {});
const has = (unit: Unit, name: string) =>
  unit.passives.includes(tianyanNodePassive(name));
const active = (unit: Unit, id: string) =>
  unit.statuses.find((status) => status.id === id);
const shieldId = 'tianyan.barrier.rampart';
// 滋荣在相邻两回合结算，交替记录当回合和上一回合原定的受术者。
const regrowthRecipientKey = (round: number, targetId: string) =>
  'tianyan_regrowth_recipient:' + (round % 2) + ':' + targetId;
const health = (unit: Unit) => unit.attrs.hp / unit.attrs.maxHp;
function event(
  ctx: BattleContext,
  source: Unit,
  id: string,
  name: string,
  target?: Unit,
) {
  ctx.emit({
    type: EventType.MechanicTriggered,
    mechanicId: 'tianyan.' + id,
    name,
    sourceId: source.id,
    targetId: target?.id,
  });
}

function orderedAllies(
  ctx: BattleContext,
  source: Unit,
  injured: boolean,
  exclude: Unit[] = [],
  bySlot = false,
) {
  const pool = selectableAllyTargets(
    source,
    ctx.state.units,
    ctx.skills,
    ctx.statusDefs,
  ).filter((unit) => !exclude.includes(unit));
  return (
    injured
      ? injuredAllyTargets(source, pool, ctx.skills, ctx.statusDefs)
      : pool
  ).sort(
    (a, b) =>
      health(a) - health(b) ||
      (bySlot
        ? 0
        : recoverableHp(b) - b.attrs.hp - (recoverableHp(a) - a.attrs.hp)) ||
      a.slot - b.slot,
  );
}

function healing(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  amount: number,
) {
  applyHeal(
    ctx,
    source,
    target,
    Math.floor(amount),
    false,
    false,
    false,
    DamageOrigin.HookDerived,
  );
}

function shield(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  amount: number,
  name: string,
) {
  const existing = target.barriers.find((barrier) => barrier.kind === shieldId);
  const adjusted =
    ctx.hooks.emit(HookName.OnBarrierCalc, {
      source,
      target,
      barrier: amount,
      skillId: ctx.currentAction?.skillId,
      origin: DamageOrigin.ActionDirect,
    }).barrier ?? amount;
  if (existing && existing.current > adjusted) return false;
  applyBarrier(ctx, source, target, {
    id: shieldId,
    kind: shieldId,
    name,
    amount: adjusted,
    duration: 1,
    damageKinds: ['physical', 'spell'],
  });
  return adjusted > 0;
}

type StatusSelector = (
  status: NonNullable<ReturnType<typeof active>>,
) => boolean;
function dispel(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  eligible: StatusSelector,
  limit: number,
  priority: (status: Unit['statuses'][number]) => number = () => 0,
) {
  const picked = target.statuses
    .filter(eligible)
    .sort(
      (a, b) =>
        priority(a) - priority(b) ||
        b.remainingRounds - a.remainingRounds ||
        a.appliedRound - b.appliedRound,
    )
    .slice(0, limit);
  for (const status of picked)
    removeStatus(
      ctx,
      target,
      status.id,
      StatusRemoveReason.Dispel,
      status.sourceId,
      source,
    );
  return picked.length > 0;
}

function clarityCandidates(ctx: BattleContext, unit: Unit, target: Unit) {
  const canBreakSeal =
    target === unit
      ? has(unit, 'self_cleanse') && !unit.combatFacts?.tianyan_self_cleanse
      : has(unit, 'rescue') &&
        !unit.combatFacts?.tianyan_rescue &&
        (ctx.pendingActionIds?.has(target.id) ?? true);
  return target.statuses.filter((status) => {
    const def = ctx.statusDefs.get(status.id);
    if (!def || def.dispellable === false) return false;
    if (def.sealScope)
      return canBreakSeal && def.sealScope === 'skills' && !def.blocksRevive;
    return !def.isSeal && (def.category === 'dot' || def.category === 'debuff');
  });
}

export function tianyanTargetEligible(
  ctx: BattleContext,
  unit: Unit,
  target: Unit,
  skill: SkillDef,
): boolean {
  if (skill.id !== Skill.Clarity) return true;
  const restricted = unit.statuses.filter((status) =>
    sealBlocks(ctx.statusDefs.get(status.id)?.sealScope, 'skill'),
  );
  if (
    restricted.length > 0 &&
    skill.selfCleanse &&
    (target !== unit ||
      restricted.length !== 1 ||
      ctx.statusDefs.get(restricted[0].id)?.sealScope !== 'skills' ||
      !clarityCandidates(ctx, unit, unit).includes(restricted[0]))
  )
    return false;
  return clarityCandidates(ctx, unit, target).length > 0;
}

function clarity(ctx: BattleContext, source: Unit, target: Unit) {
  const candidates = clarityCandidates(ctx, source, target);
  const seal = candidates.find(
    (status) => ctx.statusDefs.get(status.id)?.sealScope === 'skills',
  );
  if (seal) {
    removeStatus(
      ctx,
      target,
      seal.id,
      StatusRemoveReason.Dispel,
      seal.sourceId,
      source,
    );
    facts(source)[
      source === target ? 'tianyan_self_cleanse' : 'tianyan_rescue'
    ] = 1;
    if (source === target && source.skillOverrides[Skill.Clarity])
      source.skillOverrides[Skill.Clarity].selfCleanse = false;
    return;
  }
  const dot = (status: (typeof candidates)[number]) =>
    ctx.statusDefs.get(status.id)?.category === 'dot';
  if (target !== source && has(source, 'clean_pair')) {
    for (const isDot of [true, false])
      dispel(
        ctx,
        source,
        target,
        (s) => candidates.includes(s) && dot(s) === isDot,
        1,
      );
  } else
    dispel(
      ctx,
      source,
      target,
      (s) => candidates.includes(s),
      1,
      (s) => (dot(s) ? 0 : 1),
    );
}

function snapshotStatus(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  id: string,
  duration: number,
  values: Record<string, number>,
) {
  const state = facts(target);
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, state[key]]),
  );
  Object.assign(state, values);
  if (
    applyStatus(ctx, target, id, duration, source.id, {
      refreshEqualPriority: true,
    }) === 'applied'
  ) {
    return true;
  }
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete state[key];
    else state[key] = value;
  }
  return false;
}

function slow(ctx: BattleContext, source: Unit, target: Unit, rate: number) {
  const old = active(target, Status.Bind)?.speedMod ?? 0;
  snapshotStatus(ctx, source, target, Status.Bind, 1, {
    tianyan_slow: Math.floor((effectiveSpeed(target) - old) * rate),
  });
}

function weaken(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  rate: number,
  groupOnly = false,
) {
  const old = active(target, Status.Weaken);
  const previous = target.combatFacts?.tianyan_weaken ?? 0;
  if (
    old &&
    (previous > rate ||
      (previous === rate &&
        !target.combatFacts?.tianyan_weaken_group &&
        groupOnly))
  )
    return;
  snapshotStatus(ctx, source, target, Status.Weaken, 1, {
    tianyan_weaken: rate,
    tianyan_weaken_group: Number(groupOnly),
  });
}

function breakDefense(ctx: BattleContext, source: Unit, target: Unit) {
  const attrs = effectiveAttrs(target);
  const old = active(target, Status.Crack)?.attrMods;
  snapshotStatus(
    ctx,
    source,
    target,
    Status.Crack,
    has(source, 'extend_crack') ? 2 : 1,
    {
      tianyan_spell_break: Math.floor(
        (attrs.magicDef - (old?.magicDef ?? 0)) * 0.1,
      ),
      tianyan_phys_break: has(source, 'fracture')
        ? Math.floor((attrs.physicalDef - (old?.physicalDef ?? 0)) * 0.08)
        : 0,
    },
  );
}

function melt(ctx: BattleContext, source: Unit, target: Unit, rate: number) {
  const attrs = effectiveAttrs(target);
  const old = active(target, Status.Melt)?.attrMods;
  snapshotStatus(ctx, source, target, Status.Melt, 1, {
    tianyan_phys_melt: Math.floor(
      (attrs.physicalAtk - (old?.physicalAtk ?? 0)) * rate,
    ),
    tianyan_spell_melt: Math.floor(
      (attrs.magicAtk - (old?.magicAtk ?? 0)) * rate,
    ),
  });
}

function regrowth(
  ctx: BattleContext,
  source: Unit,
  level: number,
  attack: number,
  consecutive: boolean,
) {
  const first = orderedAllies(ctx, source, false).find(
    (unit) =>
      healTakenFactor(unit) > 0 &&
      !passiveSkills(ctx.skills, unit).some(
        (passive) => passive.innate?.rejectHpRecovery,
      ),
  );
  if (!first) return;
  const [second] =
    consecutive && has(source, 'regrow_extra')
      ? orderedAllies(ctx, source, true, [first])
      : [];
  const startNow = has(source, 'first_tick');
  const round = ctx.state.round;
  const recipients = second ? [first, second] : [first];
  const base = Math.floor((85 * level + 10 * attack) / 100);
  for (const target of recipients) {
    facts(source)[regrowthRecipientKey(round, target.id)] = round;
  }
  for (const [i, target] of recipients.entries()) {
    const amount = i ? Math.floor((base * 60) / 100) : base;
    const old = active(target, Status.Regrowth);
    if (old && (target.combatFacts?.tianyan_regrowth ?? 0) > amount) continue;
    const applied = snapshotStatus(ctx, source, target, Status.Regrowth, 2, {
      tianyan_regrowth: amount,
      tianyan_regrowth_first_now: Number(startNow),
      tianyan_regrowth_pass: Number(has(source, 'transfer_tick')),
    });
    if (startNow && applied) healing(ctx, source, target, amount);
  }
}

function rampart(
  ctx: BattleContext,
  source: Unit,
  level: number,
  attack: number,
) {
  const [ally] = orderedAllies(ctx, source, false, [source]);
  const self = Math.floor(3 * level + 0.15 * attack);
  const other = Math.floor(level + 0.08 * attack);
  const combine = !!ally && health(ally) < 0.5 && has(source, 'concentrate');
  if (!combine) shield(ctx, source, source, self, '烬垒');
  if (
    ally &&
    shield(ctx, source, ally, other + (combine ? self : 0), '烬垒') &&
    has(source, 'shield_cleanse')
  )
    dispel(
      ctx,
      source,
      ally,
      (s) =>
        ctx.statusDefs.get(s.id)?.category === 'dot' &&
        ctx.statusDefs.get(s.id)?.dispellable !== false,
      1,
    );
}

function strike(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  target: Unit,
  numeric: {
    coeff: number;
    power: number;
    primary?: boolean;
    ignore?: number;
    result?: number;
    derived?: boolean;
    before?: () => void;
  },
) {
  if (!isStanding(target)) return;
  return resolveStrike(ctx, {
    source,
    target,
    kind: DamageKind.Spell,
    skillId: skill.id,
    formula: skill.formula,
    coeff: numeric.coeff,
    power: numeric.power,
    skillLevel: skillLevelOf(source, skill.id),
    isPrimary: numeric.primary,
    defenseIgnore: numeric.ignore,
    resultFactor: numeric.result,
    origin: numeric.derived
      ? DamageOrigin.HookDerived
      : DamageOrigin.ActionDirect,
    beforeSpellImpact: numeric.before,
  });
}

export function tianyanElementStrike(
  source: Unit,
  element: TianyanElement,
  reaction: 'generate' | 'overcome' | undefined,
  level: number,
  index: number,
  count: number,
) {
  const numeric = TIANYAN_ORDINARY[element];
  const normalCount = 2 + Number(level >= 35);
  const wildfire = element === 'fire' && reaction === 'generate';
  const primary = index === 0;
  let coeff: number = primary ? numeric.coeff : numeric.secondary;
  if (
    wildfire &&
    index >= normalCount &&
    !(index === normalCount && has(source, 'flare'))
  )
    coeff = 0.48;
  if (element === 'water' && reaction === 'overcome' && has(source, 'focus'))
    coeff = 1.15;
  let bonus = element === 'water' && reaction === 'overcome' ? 0.18 : 0;
  if (wildfire && count <= normalCount) {
    if (count >= 2 && has(source, 'field')) bonus = 0.12;
    else if (primary) bonus = 0.18;
  }
  return {
    coeff,
    power: numeric.power * level,
    primary,
    result: 1 + bonus,
    ignore: element === 'metal' && reaction === 'generate' ? 0.12 : undefined,
  };
}

export function tianyanUltimateStrike(
  form: 'generate' | 'overcome',
  level: number,
  index: number,
) {
  return {
    coeff: form === 'overcome' ? 1.65 : index ? 0.96 : 1.5,
    power: 1.1 * level,
    result: 1,
    primary: index === 0,
    ignore: form === 'overcome' ? 0.4 : 0,
  };
}

export const tianyanUltimateHeal = (level: number, attack: number) =>
  Math.floor(1.6 * level + 0.24 * attack);

function applyElement(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
  element: TianyanElement,
) {
  const round = ctx.state.round;
  const level = skillLevelOf(source, skill.id);
  const attack = effectiveAttrs(source).magicAtk;
  const reaction = tianyanReactionOf(source, element);
  const generate = reaction?.kind === 'generate';
  const overcome = reaction?.kind === 'overcome';
  const consecutive =
    generate && round > 1 && facts(source)[Fact.Generate] === round - 1;
  const normalCount = 2 + Number(level >= 35);
  const wildfire = element === 'fire' && generate;
  const first = targets[0];
  let mainHit = false;
  let anyHit = false;
  let killed = false;
  let mainKilled = false;
  facts(source)[Fact.Started] = 1;
  if (reaction)
    event(ctx, source, 'reaction.' + reaction.kind, reaction.name, first);

  for (const [i, target] of targets.entries()) {
    if (ctx.state.result || !isStanding(target)) continue;
    const primary = i === 0;
    const expanded = wildfire && i >= normalCount;
    const numeric = tianyanElementStrike(
      source,
      element,
      reaction?.kind,
      level,
      i,
      targets.length,
    );
    let stripShield = false;
    let before: (() => void) | undefined;
    if (primary && element === 'metal' && overcome) {
      const defenseBuff = (status: Unit['statuses'][number]) =>
        (status.attrMods.magicDef ?? 0) > 0 ||
        (status.attrMods.physicalDef ?? 0) > 0 ||
        status.damageTakenSpell < 1 ||
        status.damageTakenPhysical < 1 ||
        !!ctx.statusDefs
          .get(status.id)
          ?.modifiers?.some(
            (modifier) => modifier.damageTakenBonus !== undefined,
          );
      const eligibleBuff = (status: Unit['statuses'][number]) => {
        const def = ctx.statusDefs.get(status.id);
        return (
          def?.category === 'buff' &&
          def.dispellable !== false &&
          def.dispelClass !== 'art' &&
          !def.id.startsWith('dao_equipment.') &&
          !def.kind.startsWith('dao_equipment.') &&
          !def.untilBattleEnd &&
          !def.selfRestriction &&
          !def.blocksRevive &&
          !def.physicalGuard?.barrierId &&
          !target.barriers.some(
            (barrier) =>
              barrier.linkedStatusId === status.id &&
              barrier.sourceId === status.sourceId,
          )
        );
      };
      if (
        has(source, 'exposed') &&
        target.statuses.some(
          (status) => eligibleBuff(status) && defenseBuff(status),
        )
      )
        numeric.result = Math.min(1.24, numeric.result + 0.1);
      before = () => {
        const extra =
          !facts(source).tianyan_extra_strip && has(source, 'strip_hard');
        const stripped = dispel(
          ctx,
          source,
          target,
          eligibleBuff,
          extra ? 2 : 1,
          (status) => (defenseBuff(status) ? 0 : 1),
        );
        if (stripped && extra) facts(source).tianyan_extra_strip = 1;
        stripShield = !stripped && has(source, 'strip_shield');
      };
    }
    const result = strike(ctx, source, skill, target, { ...numeric, before });
    if (!result) continue;
    anyHit = true;
    if (primary) mainHit = true;
    if (result.defeated) {
      killed = true;
      if (primary) mainKilled = true;
    }
    if (!isStanding(target) || ctx.state.result) continue;
    if (stripShield)
      absorbBarriers(
        ctx,
        target,
        Math.floor(1.4 * level),
        1,
        0,
        source,
        true,
        DamageKind.Spell,
      );
    if (element === 'wood') {
      slow(ctx, source, target, primary && has(source, 'slow') ? 0.16 : 0.08);
      if (overcome && primary) breakDefense(ctx, source, target);
    }
    if (element === 'fire') {
      if (overcome && (primary || !has(source, 'melt_focus')))
        melt(ctx, source, target, has(source, 'melt_focus') ? 0.16 : 0.08);
      if (expanded && has(source, 'flare') && i === normalCount)
        event(ctx, source, 'flare', '飞燎', target);
    }
    if (
      element === 'earth' &&
      (primary || (consecutive && has(source, 'guard')))
    ) {
      const heavy = primary && overcome && has(source, 'heavy_weaken');
      const formed =
        primary &&
        !heavy &&
        generate &&
        has(source, 'hold_defense') &&
        active(target, Status.Melt)?.sourceId === source.id;
      const groupOnly =
        primary && !heavy && !formed && has(source, 'formation');
      weaken(
        ctx,
        source,
        target,
        heavy ? 0.24 : formed ? 0.22 : groupOnly ? 0.2 : 0.12,
        groupOnly,
      );
      if (
        primary &&
        overcome &&
        !heavy &&
        resolveStatusEffect(
          ctx,
          source,
          target,
          skill,
          {
            type: 'applyStatus',
            statusId: Status.Seal,
            duration: 1,
            hit: 'seal',
          },
          makeEnv(source, skill, targets),
        ) === 'applied' &&
        has(source, 'seal_slow')
      )
        slow(ctx, source, target, 0.12);
    }
    if (
      primary &&
      consecutive &&
      isStanding(target) &&
      has(source, 'heaven') &&
      facts(source)[Fact.Heaven] !== round
    ) {
      facts(source)[Fact.Heaven] = round;
      event(ctx, source, 'heaven', '天人·追加', target);
      strike(ctx, source, skill, target, {
        coeff: 0.4,
        power: 0.85 * level,
        primary: true,
        derived: true,
      });
    }
  }

  if (generate && anyHit) {
    facts(source)[Fact.Generate] = round;
    if (element === 'earth') rampart(ctx, source, level, attack);
    if (element === 'wood' && !ctx.state.result)
      regrowth(ctx, source, level, attack, consecutive);
    if (element === 'water') {
      const wounded = orderedAllies(ctx, source, true).slice(
        0,
        has(source, 'divided') ? 2 : 1,
      );
      const base = Math.floor((160 * level + 16 * attack) / 100);
      const amount =
        wounded.length === 2 ? Math.floor((base * 75) / 100) : base;
      for (const ally of wounded) healing(ctx, source, ally, amount);
    }
    if (consecutive && has(source, 'extend_shield')) {
      for (const ally of ctx.state.units)
        for (const barrier of ally.barriers)
          if (
            barrier.kind === shieldId &&
            barrier.sourceId === source.id &&
            barrier.appliedRound === round - 1
          )
            barrier.remainingRounds++;
    }
    if (killed && has(source, 'kill_mana')) {
      const amount = Math.min(
        30,
        Math.floor((ctx.currentAction?.paidMpCost ?? 0) * 0.2),
      );
      applyEffect(
        ctx,
        source,
        skill,
        { type: 'restoreMp', power: amount },
        [source],
        makeEnv(source, skill, [source]),
      );
    }
  }
  let retain = false;
  if (overcome && mainHit) {
    facts(source)[Fact.Overcome] = round;
    if (mainKilled && has(source, 'retain') && !facts(source).tianyan_retain) {
      facts(source).tianyan_retain = 1;
      retain = true;
      event(ctx, source, 'retain', '回印', first);
    } else if (
      isStanding(first) &&
      has(source, 'control') &&
      (facts(source)[Fact.ControlReady] ?? 0) <= round
    ) {
      facts(source)[Fact.ControlReady] = round + 3;
      retain = true;
      event(ctx, source, 'control', '镇世·保印', first);
    }
    if (isStanding(first) && !ctx.state.result) {
      if (has(source, 'refuse'))
        applyStatus(ctx, first, Status.Refuse, 1, source.id);
      if (
        ctx.pendingActionIds &&
        !ctx.pendingActionIds.has(first.id) &&
        has(source, 'late_speed')
      )
        applyStatus(ctx, source, Status.Haste, 1, source.id);
      const rage = resourceOf(first, RAGE);
      if (
        rage &&
        rage.current >= 120 &&
        first.kind === UnitKind.Player &&
        ctx.pendingActionIds?.has(first.id) &&
        has(source, 'take_rage') &&
        !facts(source).tianyan_take_rage &&
        facts(first).tianyan_take_rage_round !== round
      ) {
        const before = rage.current;
        rage.current -= 20;
        facts(source).tianyan_take_rage = 1;
        facts(first).tianyan_take_rage_round = round;
        ctx.emit({
          type: EventType.ResourceChanged,
          sourceId: source.id,
          unitId: first.id,
          resourceId: RAGE,
          before,
          after: rage.current,
        });
      }
    }
  }
  if (!retain && !ctx.state.result && isStanding(source))
    applyStatus(ctx, source, tianyanMarkId(element), 1, source.id);
}

function ultimate(
  ctx: BattleContext,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  const form = tianyanUltimateForm(source, ctx.state.round);
  if (!form) return;
  const level = skillLevelOf(source, skill.id);
  const attack = effectiveAttrs(source).magicAtk;
  event(
    ctx,
    source,
    'ultimate.' + form,
    '五气归元·' + (form === 'generate' ? '生' : '克'),
    targets[0],
  );
  let hit = false;
  for (const [i, target] of targets.entries()) {
    if (ctx.state.result) break;
    hit =
      Boolean(
        strike(
          ctx,
          source,
          skill,
          target,
          tianyanUltimateStrike(form, level, i),
        ),
      ) || hit;
  }
  if (hit && form === 'generate')
    for (const target of orderedAllies(ctx, source, true, [], true).slice(0, 2))
      healing(ctx, source, target, tianyanUltimateHeal(level, attack));
  if (!ctx.state.result && isStanding(source)) {
    source.flags.skipNextAction = true;
    applyStatus(ctx, source, Status.Rest, 1, source.id);
  }
}

export function applyTianyanRule(
  ctx: BattleContext,
  key: string,
  source: Unit,
  skill: SkillDef,
  targets: Unit[],
) {
  if (!targets[0]) return;
  const element = tianyanElementOf(skill.id);
  if ((ctx.invokingAttackSkills || ctx.invokedSkillDepth) && element) {
    const level = skillLevelOf(source, skill.id);
    for (const [i, target] of targets.entries())
      strike(
        ctx,
        source,
        skill,
        target,
        tianyanElementStrike(
          source,
          element,
          undefined,
          level,
          i,
          targets.length,
        ),
      );
    return;
  }
  if (key === 'tianyan.elemental' && element)
    applyElement(ctx, source, skill, targets, element);
  else if (key === 'tianyan.ultimate') ultimate(ctx, source, skill, targets);
  else if (key === 'tianyan.clarity') clarity(ctx, source, targets[0]);
}

export function tianyanNewBarrierAmount(
  ctx: BattleContext,
  target: Unit,
  amount: number,
  barrier: Pick<Unit['barriers'][number], 'absorbsHealing' | 'damageKinds'>,
): number {
  if (
    barrier.absorbsHealing ||
    (barrier.damageKinds &&
      !barrier.damageKinds.some(
        (kind) => kind === DamageKind.Physical || kind === DamageKind.Spell,
      )) ||
    !active(target, Status.Refuse)
  )
    return amount;
  const reduction = Math.min(240, Math.floor((amount * 35) / 100));
  if (reduction > 0)
    removeStatus(ctx, target, Status.Refuse, StatusRemoveReason.Consumed);
  return amount - reduction;
}

export function bindTianyanBattleRules(ctx: BattleContext) {
  for (const unit of ctx.state.units) {
    const skill =
      unit.skillOverrides[Skill.Clarity] ?? ctx.skills.get(Skill.Clarity);
    if (
      skill &&
      unit.skills.includes(Skill.Clarity) &&
      has(unit, 'self_cleanse') &&
      !unit.combatFacts?.tianyan_self_cleanse
    )
      unit.skillOverrides[Skill.Clarity] = { ...skill, selfCleanse: true };
  }
  ctx.hooks.on(HookName.OnRoundStart, () => {
    if (ctx.state.round !== 1) return;
    for (const unit of ctx.state.units) {
      const open = (['wood', 'fire', 'water'] as const).find((element) =>
        has(unit, element + '_open'),
      );
      if (open && isStanding(unit) && !tianyanMarkOf(unit))
        applyStatus(ctx, unit, tianyanMarkId(open), 1, unit.id);
    }
  });
  ctx.hooks.on(HookName.OnHitCalc, (hit) => {
    const source = hit.source;
    if (
      !source ||
      hit.origin !== DamageOrigin.ActionDirect ||
      (hit.kind !== DamageKind.Spell && hit.kind !== DamageKind.Physical) ||
      !active(source, Status.Weaken) ||
      !hit.target ||
      hit.target.side === source.side
    )
      return;
    if (
      source.combatFacts?.tianyan_weaken_group &&
      (ctx.currentAction?.targetIds.length ?? 0) < 2
    )
      return;
    hit.damageResultFactor =
      (hit.damageResultFactor ?? 1) *
      (1 - (source.combatFacts?.tianyan_weaken ?? 0));
    facts(source).tianyan_weaken_used = 1;
  });
  ctx.hooks.on(HookName.AfterAction, ({ source }) => {
    if (!source?.combatFacts?.tianyan_weaken_used) return;
    delete source.combatFacts.tianyan_weaken_used;
    removeStatus(ctx, source, Status.Weaken, StatusRemoveReason.Consumed);
  });
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    if (ctx.state.result) return;
    const round = ctx.state.round;
    const scheduled = ctx.state.units.flatMap((target) => {
      const status = active(target, Status.Regrowth);
      return status && isStanding(target) ? [{ target, status }] : [];
    });
    const healed = new Map<string, Unit[]>();
    for (const { target, status } of scheduled) {
      const state = facts(target);
      const source = ctx.state.units.find(
        (unit) => unit.id === status.sourceId,
      );
      if (!source) continue;
      if (status.appliedRound === round && state.tianyan_regrowth_first_now)
        continue;
      if (status.appliedRound < round - 1) continue;
      const key = source.id + ':' + status.appliedRound;
      const used = healed.get(key) ?? [];
      const recipient =
        status.appliedRound === round - 1 &&
        state.tianyan_regrowth_pass &&
        target.attrs.hp >= recoverableHp(target)
          ? orderedAllies(ctx, source, true, used).find(
              (ally) =>
                source.combatFacts?.[
                  regrowthRecipientKey(status.appliedRound, ally.id)
                ] !== status.appliedRound,
            )
          : target;
      if (recipient) {
        used.push(recipient);
        healed.set(key, used);
        healing(ctx, source, recipient, state.tianyan_regrowth ?? 0);
      }
      if (status.appliedRound < round)
        removeStatus(
          ctx,
          target,
          Status.Regrowth,
          StatusRemoveReason.Expired,
          source.id,
        );
    }
  });
}
