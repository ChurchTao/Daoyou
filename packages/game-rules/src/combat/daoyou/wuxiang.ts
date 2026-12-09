import {
  applyBarrier,
  applyEffect,
  applyStatus,
  commandRestrictions,
  effectiveAttrs,
  effectiveSpeed,
  isStanding,
  isStatusImmune,
  makeEnv,
  poolFor,
  resolveStrike,
  resourceOf,
  skillLevelOf,
  skillOf,
  type BattleContext,
  type SkillDef,
  type Unit,
} from '@daoyou/combat-core';
import { DamageKind, DamageOrigin, EventType, HookName, StatusHit, StatusRemoveReason } from '@daoyou/combat-core/enums';
import { WUXIANG_RESOURCE_ID as RESOURCE, WUXIANG_SKILL_ID as SKILL, WUXIANG_STATUS_ID as STATUS } from '@daoyou/game-content/sects/wuxiang';

type Thought = (typeof RESOURCE)[keyof typeof RESOURCE];
const colors = [RESOURCE.Still, RESOURCE.Fierce] as const;
const iceKind = 'wuxiang.ice';
const wardBarrier = 'wuxiang.barrier.ward';
const iceBarrier = 'wuxiang.barrier.ice';

const node = (unit: Unit, path: 'compassion' | 'wrath', key: string) =>
  unit.passives.includes(`wuxiang.passive.${path}.${key}`);
const status = (unit: Unit, id: string) => unit.statuses.find(active => active.id === id);
const capacity = (unit: Unit) => status(unit, STATUS.Open) ? 3 : 2;
const effectiveMagic = (unit: Unit) => effectiveAttrs(unit).magicAtk +
  (node(unit, 'compassion', 'poise') || node(unit, 'wrath', 'poise')
    ? Math.floor(0.20 * unit.level * (thoughts(unit)?.length ?? 0)) : 0);

function thoughts(unit: Unit): Thought[] | undefined {
  const still = resourceOf(unit, RESOURCE.Still);
  const fierce = resourceOf(unit, RESOURCE.Fierce);
  if (!still || !fierce) return;
  const result: Thought[] = [];
  for (const position of still.positions ?? []) result[position] = RESOURCE.Still;
  for (const position of fierce.positions ?? []) result[position] = RESOURCE.Fierce;
  return result;
}

function setThoughts(ctx: BattleContext, unit: Unit, pool: Thought[]): void {
  for (const color of colors) {
    const resource = resourceOf(unit, color);
    if (!resource) continue;
    const before = resource.current;
    const positions = pool.flatMap((thought, index) => thought === color ? [index] : []);
    resource.current = positions.length;
    resource.max = capacity(unit);
    resource.positions = positions;
    if (before !== resource.current) {
      ctx.emit({ type: EventType.ResourceChanged, sourceId: unit.id, unitId: unit.id,
        resourceId: color, before, after: resource.current });
    }
  }
}

function note(ctx: BattleContext, source: Unit, id: string, name: string, target?: Unit): void {
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: 'wuxiang.' + id, name,
    sourceId: source.id, targetId: target?.id });
}

function chance(ctx: BattleContext, source: Unit, id: string, probability: number, target?: Unit): boolean {
  if (probability <= 0) return false;
  const success = ctx.rng.chance(probability);
  ctx.emit({ type: EventType.ChanceResolved, branchId: 'wuxiang.' + id,
    sourceId: source.id, targetId: target?.id, chance: probability, success });
  return success;
}

/** The numeric resource view and the chronological positions are saved together. */
function addThought(ctx: BattleContext, source: Unit, color: Thought): boolean {
  const pool = thoughts(source);
  if (!pool || pool.length >= capacity(source)) return false;
  setThoughts(ctx, source, [...pool, color]);
  return true;
}

function addWithOverflow(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[], color: Thought): void {
  const pool = thoughts(source);
  if (!pool) return;
  const overflow = pool.length >= capacity(source) ? pool.shift() : undefined;
  setThoughts(ctx, source, [...pool, color]);
  if (!overflow) return;

  const still = overflow === RESOURCE.Still;
  const eligible = poolFor(ctx, source, skill);
  const selected = still ? eligible.find(target => !targets.includes(target)) : targets[0];
  note(ctx, source, 'overflow', still ? '寂念溢出' : '烈念溢出', selected);
  if (!selected || !eligible.includes(selected) || ctx.state.result) return;
  const level = skillLevelOf(source, skill.id);
  resolveStrike(ctx, { source, target: selected, kind: DamageKind.Spell,
    origin: DamageOrigin.HookDerived, coeff: still ? 0.8 : 0.44,
    power: level * (still ? 0.7 : 0.6), skillId: skill.id,
    defenseIgnore: brandIgnore(source), isPrimary: !still, skillLevel: level });
}

function brandIgnore(source: Unit): number {
  return 0.02 * (status(source, STATUS.Brand)?.stacks ?? 0);
}

function baseIgnore(source: Unit): number {
  return (status(source, STATUS.Open) ? 0.12 : 0) + brandIgnore(source);
}

function once(ctx: BattleContext, source: Unit, key: string): boolean {
  const facts = source.combatFacts ??= {};
  if (facts[key] === ctx.state.round) return false;
  facts[key] = ctx.state.round;
  return true;
}

function withIce(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit, hits: number, id: string): void {
  if (!isStanding(source) || !isStanding(target) || hits <= 0 || target.statuses.some(active => active.kind === iceKind)) return;
  const def = ctx.statusDefs.get(id);
  if (!def || isStatusImmune(ctx, target, def, source)) return;
  const sealBase = wuxiangIceBasePercent(source, hits);
  applyEffect(ctx, source, { ...skill, sealBase }, { type: 'applyStatus', hit: StatusHit.Seal, statusId: id, duration: 2 },
    [target], makeEnv(source, skill, [target]));
  if (!status(target, id)) return;
  const thicker = node(source, 'wrath', 'thick') && effectiveSpeed(target) > effectiveSpeed(source) ? 1.4 : 1;
  const hard = hits >= 4 && node(source, 'wrath', 'hard') ? Math.floor(1.5 * source.level) : 0;
  const amount = Math.floor(Math.floor(0.65 * effectiveMagic(source) + 3 * skillLevelOf(source, skill.id)) * thicker) + hard;
  applyBarrier(ctx, source, target, { id: iceBarrier, kind: iceBarrier, name: '冰层', amount, duration: 2,
    linkedStatusId: id, absorbsHealing: true });
}

function ward(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit | undefined): void {
  if (!target) return;
  const env = makeEnv(source, skill, [target]);
  if (applyStatus(ctx, target, STATUS.Ward, 3, source.id, { env }) !== 'applied') return;
  const buff = status(target, STATUS.Ward)!;
  const values = wuxiangWardValues(source, target);
  buff.damageTakenPhysical = 1 - values.physical;
  buff.damageTakenSpell = 1 - values.spell;
  if (node(source, 'compassion', 'fixed'))
    buff.snapshotModifiers = [{ when: { requireKind: DamageKind.Fixed, damageOrigins: [DamageOrigin.ActionDirect] }, allDamageTakenBonus: -0.05 }];
  const calculated = ctx.hooks.emit(HookName.OnBarrierCalc, { source, target, skillId: skill.id, barrier: values.amount });
  applyBarrier(ctx, source, target, { id: wardBarrier, kind: wardBarrier, name: '佛心度厄',
    amount: calculated.barrier ?? values.amount, duration: 3, linkedStatusId: STATUS.Ward });
}

export function wuxiangWardValues(source: Unit, target?: Unit) {
  const b = resourceOf(source, RESOURCE.Still)?.current ?? 0;
  const m = resourceOf(source, RESOURCE.Fierce)?.current ?? 0;
  const physical = node(source, 'compassion', 'guard') ? 0.06 : 0.05;
  const spell = node(source, 'wrath', 'guard') ? 0.06 : 0.05;
  const dual = node(source, 'compassion', 'dual') && b > 0 && m > 0 ? 0.02 : 0;
  const amount = Math.floor(0.9 * effectiveMagic(source) + 5 * skillLevelOf(source, SKILL.Ward)) +
    (node(source, 'compassion', 'shield') ? Math.floor(0.8 * source.level) : 0);
  const rescue = target && node(source, 'compassion', 'rescue') && target.id !== source.id && target.kind === 'player' &&
    target.attrs.hp < 0.4 * target.attrs.maxHp;
  return { amount: Math.floor(amount * (rescue ? 1.1 : 1)),
    physical: Math.min(3 * physical, b * physical + dual), spell: Math.min(3 * spell, m * spell + dual) };
}

export function wuxiangExtraThoughtChance(source: Unit, id: string): number {
  const open = Boolean(status(source, STATUS.Open));
  const fierce = id === SKILL.Strike;
  const path = fierce ? 'wrath' : 'compassion';
  return (open ? 0.40 : 0) + (node(source, path, 'terminal') ? 0.30 : 0) +
    (open && fierce && node(source, 'wrath', 'extra') ? 0.05 : 0);
}

export function wuxiangIceBasePercent(source: Unit, hits: number): number {
  return Math.min(35, 6 + 4 * hits +
    (node(source, 'wrath', 'chill') ? 2 : 0) + 2 * (status(source, STATUS.Focus)?.stacks ?? 0));
}

export function wuxiangFireMarkFactor(source: Unit, target: Unit): number {
  return status(target, STATUS.Fire)?.sourceId === source.id ? 1.1 : 1;
}

export function wuxiangUltimateAllocation(source: Unit) {
  const level = skillLevelOf(source, SKILL.Overload);
  return { total: level >= 90 ? 10 : level >= 70 ? 9 : 8,
    ratio: node(source, 'compassion', 'ultimate') ? 0.6 : node(source, 'wrath', 'ultimate') ? 0.4 : 0.5 };
}

function finishCast(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]): void {
  const action = ctx.currentAction;
  if (!action) return;
  const primary = targets[0];
  if (!primary) return;
  const { id } = skill;
  const hits = action.effectiveSpellHits?.[primary.id] ?? 0;
  const impact = action.impactDamageByTarget[primary.id] ?? 0;
  const initiallyFrozen = action.initialStatusKindsByTarget[primary.id]?.includes(iceKind);
  const kills = action.killedTargetIds?.slice() ?? [];
  const pool = thoughts(source);
  if (!pool) return;
  const color = id === SKILL.Pierce || id === SKILL.Stars ? RESOURCE.Still : RESOURCE.Fierce;
  const generates = id === SKILL.Pierce || id === SKILL.Strike;
  const consumed = generates ? 0 : pool.filter(thought => thought === color).length;
  (action.afterSpellEffects ??= []).push(() => {
    if (!isStanding(source)) return;
    if (id === SKILL.Stars && impact > 0 && isStanding(primary) && node(source, 'compassion', 'terminal') &&
        chance(ctx, source, 'fire_mark', 0.5, primary)) {
      applyStatus(ctx, primary, STATUS.Fire, 4, source.id, { env: { ...makeEnv(source, skill, [primary]), skillLevel: source.attrs.magicAtk } });
    }
    if (!initiallyFrozen && (id === SKILL.Strike || id === SKILL.Burn))
      withIce(ctx, source, skill, primary, hits, id === SKILL.Strike ? STATUS.Ice : STATUS.SpenderIce);
    if (generates) {
      addWithOverflow(ctx, source, skill, targets, color);
      const extra = wuxiangExtraThoughtChance(source, id);
      if ((thoughts(source)?.length ?? 0) < capacity(source) && chance(ctx, source, 'extra_thought', extra))
        addThought(ctx, source, color);
    } else {
      setThoughts(ctx, source, (thoughts(source) ?? []).filter(thought => thought !== color));
    }
    const buddha = color === RESOURCE.Still;
    const killed = buddha ? kills.length > 0 : id === SKILL.Burn && kills.includes(primary.id);
    const path = buddha ? 'compassion' : 'wrath';
    if (id === SKILL.Burn && consumed > 0 && node(source, 'wrath', 'focus') && once(ctx, source, 'wuxiang_focus'))
      applyStatus(ctx, source, STATUS.Focus, 1, source.id);
    if (!killed) return;
    if (buddha && node(source, 'compassion', 'brand') && once(ctx, source, 'wuxiang_brand'))
      applyStatus(ctx, source, STATUS.Brand, 1, source.id);
    if ((id === SKILL.Pierce || id === SKILL.Burn) && node(source, path, 'refund') &&
        (thoughts(source)?.length ?? 0) < capacity(source) && once(ctx, source, 'wuxiang_refund') &&
        chance(ctx, source, 'refund', 0.5)) addThought(ctx, source, color);
    const open = status(source, STATUS.Open);
    if (open && open.remainingRounds < 7 && node(source, path, 'extend') && once(ctx, source, 'wuxiang_extend') &&
        (!buddha || chance(ctx, source, 'extend', 0.15))) open.remainingRounds += 1;
  });
}

function overload(ctx: BattleContext, source: Unit, skill: SkillDef, primary: Unit | undefined): void {
  if (!primary) return;
  const level = skillLevelOf(source, skill.id);
  const { total, ratio } = wuxiangUltimateAllocation(source);
  let still = 0;
  for (let i = 0; i < total; i++) if (ctx.rng.chance(ratio)) still++;
  note(ctx, source, 'ultimate', `魔临无间 · 寂念 ${still}／烈念 ${total - still}`);
  const targets = [primary, ...poolFor(ctx, source, skill).filter(target => target !== primary)].slice(0, still);
  if (ctx.currentAction) ctx.currentAction.targetIds = targets.length ? targets.map(target => target.id) : [primary.id];
  const common = { source, kind: DamageKind.Spell, skillId: skill.id, skillLevel: level,
    power: 0.6 * level, defenseIgnore: Math.min(0.35, baseIgnore(source)) };
  for (const target of targets) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    resolveStrike(ctx, { ...common, target, coeff: 0.50,
      isPrimary: target === primary, resultFactor: wuxiangFireMarkFactor(source, target), targetCount: targets.length });
  }
  for (let i = 0; i < total - still && isStanding(source) && isStanding(primary) && !ctx.state.result; i++) {
    resolveStrike(ctx, { ...common, target: primary, coeff: 0.34, isPrimary: true, segmentIndex: i });
  }
}

function breakIce(ctx: BattleContext, owner: Unit, target: Unit, removed: string | undefined): void {
  if (removed !== STATUS.Ice && removed !== STATUS.SpenderIce) return;
  ctx.afterCommand?.push(() => {
    if (!isStanding(owner)) return;
    if (removed === STATUS.SpenderIce && node(owner, 'wrath', 'fracture') &&
        (thoughts(owner)?.length ?? 0) < capacity(owner) && once(ctx, owner, 'wuxiang_fracture') &&
        chance(ctx, owner, 'fracture', 0.40, target)) addThought(ctx, owner, RESOURCE.Fierce);
    const skill = skillOf(ctx.skills, owner, SKILL.Strike);
    if (!skill || !node(owner, 'wrath', 'terminal') || !isStanding(target) || ctx.state.result || owner.flags.skipNextAction ||
        commandRestrictions(ctx, owner, 'skill', skill).current ||
        target.statuses.some(active => active.kind === iceKind) || !poolFor(ctx, owner, skill).includes(target) ||
        !chance(ctx, owner, 'ice_followup', 0.20, target)) return;
    note(ctx, owner, 'ice_followup', '暗影迷心 · 追击迷心障', target);
    const level = skillLevelOf(owner, skill.id);
    const barrier = () => target.barriers.find(current => current.absorbsHealing)?.current ?? 0;
    let hits = 0;
    for (let i = 0; i < 2 && isStanding(owner) && isStanding(target) && !ctx.state.result; i++) {
      const before = target.attrs.hp + barrier();
      resolveStrike(ctx, { source: owner, target, kind: DamageKind.Spell, origin: DamageOrigin.HookDerived,
        skillId: skill.id, coeff: 0.44, power: 0.60 * level, skillLevel: level,
        defenseIgnore: baseIgnore(owner), isPrimary: true, segmentIndex: i });
      if (target.attrs.hp + barrier() < before) hits++;
    }
    withIce(ctx, owner, skill, target, hits, STATUS.FollowUpIce);
  });
}

export function bindWuxiangBattleRules(ctx: BattleContext): void {
  const practitioners = ctx.state.units.filter(unit => unit.passives.includes(SKILL.Mind));
  if (!practitioners.length) return;
  ctx.hooks.on(HookName.OnRoundStart, () => {
    if (ctx.state.round !== 1) return;
    for (const unit of practitioners) {
      setThoughts(ctx, unit, thoughts(unit) ?? []);
      if (node(unit, 'compassion', 'entry')) addThought(ctx, unit, RESOURCE.Still);
      if (node(unit, 'wrath', 'entry')) addThought(ctx, unit, RESOURCE.Fierce);
    }
  });
  ctx.hooks.on(HookName.OnDotCalc, ({ source, target, dotStatusId, damage }) => {
    if (source && target && dotStatusId === STATUS.Fire && (damage ?? 0) > 0)
      note(ctx, source, 'fire_tick', '火纹灼伤', target);
  });
  ctx.hooks.on(HookName.OnBeforeDown, ({ target }) => {
    if (!target || !practitioners.includes(target)) return;
    const pool = thoughts(target);
    if (pool?.length && chance(ctx, target, 'downed_thought', 0.5))
      setThoughts(ctx, target, pool.slice(1));
  });
  ctx.hooks.on(HookName.OnStatusRemoved, ({ source, target, removedStatusId, statusRemoveReason }) => {
    if (!target) return;
    if (removedStatusId === STATUS.Open && statusRemoveReason !== StatusRemoveReason.Replaced)
      setThoughts(ctx, target, (thoughts(target) ?? []).slice(0, 2));
    if (source && statusRemoveReason === StatusRemoveReason.BarrierBroken)
      breakIce(ctx, source, target, removedStatusId);
  });
}

export function applyWuxiangRule(ctx: BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]): void {
  switch (key) {
    case 'wuxiang.finish': finishCast(ctx, source, skill, targets); break;
    case 'wuxiang.ward': ward(ctx, source, skill, targets[0]); break;
    case 'wuxiang.overload': overload(ctx, source, skill, targets[0]); break;
    case 'wuxiang.open_vessel':
      if (applyStatus(ctx, source, STATUS.Open, 7, source.id, { env: makeEnv(source, skill, [source]) }) === 'applied')
        setThoughts(ctx, source, thoughts(source) ?? []);
      break;
  }
}
