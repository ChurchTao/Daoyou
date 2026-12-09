import {
  applyHpRestore, applySplashDamage, applyStatus, effectiveAttrs, effectiveSpeed,
  isStanding, poolFor, removeStatus, resolveStrike, resourceOf, skillLevelOf,
  type BattleContext, type SkillDef, type Unit,
} from '@daoyou/combat-core';
import { DamageKind, DamageOrigin, EffectType, EventType, HookName, StatusRemoveReason, UnitKind } from '@daoyou/combat-core/enums';
import { evalExpr } from '@daoyou/combat-core/expr';
import { DAO_RAGE_RESOURCE_ID as RAGE } from '@daoyou/game-content/equipment/special';
import {
  WANQIAO_GATHER_PASSIVE_ID, WANQIAO_RESOURCE_ID, WANQIAO_SKILL_ID as SKILL, WANQIAO_STATUS_ID as STATUS,
} from '@daoyou/game-content/sects/wanqiao';

const chime = WANQIAO_RESOURCE_ID.Chime;
const capacity = 7;
const ordinaryCrit = [0.05, 0.07, 0.09, 0.11, 0.14, 0.18, 0.22];
const active = (unit: Unit, id: string) => unit.statuses.find(status => status.id === id);
const resonance = (unit: Unit, node: string) => unit.passives.includes('wanqiao.passive.resonance.' + node);
const subtlety = (unit: Unit, node: string) => unit.passives.includes('wanqiao.passive.subtlety.' + node);
const facts = (unit: Unit) => unit.combatFacts ??= {};
const points = (unit: Unit) => resourceOf(unit, chime)?.current ?? 0;
const practitioner = (unit: Unit) => unit.passives.includes(WANQIAO_GATHER_PASSIVE_ID);

function solo(ctx: BattleContext, unit: Unit) {
  return ctx.state.units.filter(ally => ally.side === unit.side && practitioner(ally) && isStanding(ally)).length === 1;
}

function note(ctx: BattleContext, source: Unit, key: string, name: string, target?: Unit) {
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: 'wanqiao.' + key, name,
    sourceId: source.id, targetId: target?.id });
}

function chance(ctx: BattleContext, source: Unit, key: string, probability: number, target?: Unit): boolean {
  const success = ctx.rng.chance(probability);
  ctx.emit({ type: EventType.ChanceResolved, branchId: 'wanqiao.' + key,
    sourceId: source.id, targetId: target?.id, chance: probability, success });
  return success;
}

function once(ctx: BattleContext, unit: Unit, key: string): boolean {
  const id = 'wanqiao_round_' + key;
  if (facts(unit)[id] === ctx.state.round) return false;
  facts(unit)[id] = ctx.state.round;
  return true;
}

function setResource(ctx: BattleContext, unit: Unit, id: string, amount: number) {
  const resource = resourceOf(unit, id);
  if (!resource) return;
  const before = resource.current;
  resource.current = Math.min(resource.max ?? Infinity, Math.max(0, amount));
  if (before !== resource.current) ctx.emit({
    type: EventType.ResourceChanged, sourceId: unit.id, unitId: unit.id, resourceId: id,
    before, after: resource.current,
  });
}

function applyBuff(ctx: BattleContext, source: Unit, target: Unit, id: string, rounds: number, value: number) {
  return applyStatus(ctx, target, id, rounds, source.id, {
    env: { source, target, targets: 1, skillLevel: value },
  }) === 'applied';
}

function addChime(ctx: BattleContext, unit: Unit, amount: number) {
  const before = points(unit);
  if (!isStanding(unit) || amount <= 0 || !resourceOf(unit, chime)) return;
  const sum = before + amount;
  setResource(ctx, unit, chime, sum);
  if (before < capacity && sum >= capacity) {
    applyStatus(ctx, unit, STATUS.Gathered, 1, unit.id);
    if ((active(unit, STATUS.Echo)?.stacks ?? 0) < 3)
      applyStatus(ctx, unit, STATUS.Echo, 1, unit.id);
    note(ctx, unit, 'gathered', '聚声');
  }
  if (sum <= capacity || !(resonance(unit, 'overflow') || subtlety(unit, 'overflow'))) return;
  const data = facts(unit);
  if (once(ctx, unit, 'overflow')) data.wanqiao_overflow = 0;
  const excess = Math.min(sum - capacity, 2 - (data.wanqiao_overflow ?? 0));
  if (excess <= 0) return;
  data.wanqiao_overflow = (data.wanqiao_overflow ?? 0) + excess;
  applyHpRestore(ctx, unit, unit, excess * Math.floor(2.5 * unit.level));
}

function harmony(ctx: BattleContext, source: Unit, rounds = 7) {
  const level = skillLevelOf(source, SKILL.Harmony);
  const percent = resonance(source, 'deep_song') ? 138 : 120;
  applyBuff(ctx, source, source, STATUS.Harmony, rounds, Math.floor(level * percent / 100));
}

export function wanqiaoSupportValues(source: Unit, skillId: string, target: Unit) {
  const level = skillLevelOf(source, skillId);
  const attack = source.attrs.magicAtk;
  if (skillId === SKILL.Flow) {
    return {
      ally: Math.floor(Math.min(0.08 * attack, 1.20 * level)) +
        (resonance(source, 'crossing') ? Math.floor(0.30 * level) : 0),
      self: Math.floor(Math.min(0.30 * target.attrs.speed, 1.10 * level)),
    };
  }
  const boost = resonance(source, 'wind_boost') ? 1.10 : 1;
  return {
    ally: Math.floor(Math.min(0.12 * attack, 1.60 * level) * boost),
    self: Math.floor(Math.min(0.12 * target.attrs.physicalAtk, 1.30 * level) * boost),
  };
}

function support(ctx: BattleContext, source: Unit, skill: SkillDef, target: Unit) {
  const flow = skill.id === SKILL.Flow;
  const targetStatus = flow ? STATUS.FlowAlly : STATUS.WindAlly;
  const selfStatus = flow ? STATUS.FlowSelf : STATUS.WindSelf;
  const values = wanqiaoSupportValues(source, skill.id, target);
  if (applyBuff(ctx, source, target, targetStatus, 5, values.ally)) {
    for (const other of ctx.state.units) {
      if (other !== target) removeStatus(ctx, other, targetStatus, StatusRemoveReason.Replaced, source.id);
    }
  }
  if (applyBuff(ctx, source, source, selfStatus, 5, values.self) && flow)
    facts(source).wanqiao_flow_slow_ally = Number(target.attrs.speed < source.attrs.speed);
  if (skillLevelOf(source, skill.id) >= 70)
    addChime(ctx, source, active(source, STATUS.Harmony) ? 2 : 1);
}

function grow(ctx: BattleContext, source: Unit, id: string, max = 5) {
  if ((active(source, id)?.stacks ?? 0) < max) applyStatus(ctx, source, id, 1, source.id);
}

function afterStrike(ctx: BattleContext, source: Unit, skill: SkillDef, q: number, killed: boolean, harmonized: boolean) {
  if (!isStanding(source)) return;
  const data = facts(source);
  const group = skill.id === SKILL.Chorus;
  const gathered = q === capacity;
  if (gathered && resonance(source, 'answer')) data.wanqiao_answer = 1;
  let gain = gathered ? Number(subtlety(source, 'refill')) : 1 + Number(harmonized);
  if (killed) {
    if (group && resonance(source, 'hundred') && once(ctx, source, 'hundred')) {
      grow(ctx, source, STATUS.Hundred);
      const buff = active(source, STATUS.Hundred);
      if (buff) buff.attrMods.magicAtk = Math.floor(0.20 * source.level) * buff.stacks;
    }
    if (group && subtlety(source, 'return_line') && source.skills.includes(SKILL.Harmony) &&
        chance(ctx, source, 'return_line', 0.10) && (active(source, STATUS.Harmony)?.remainingRounds ?? 0) <= 3)
      harmony(ctx, source, 3);
    const startedWithAid = harmonized || ctx.currentAction?.initialSourceStatusIds?.some(id => id === STATUS.FlowSelf || id === STATUS.WindSelf);
    if (resonance(source, 'voices') && startedWithAid &&
        once(ctx, source, 'voices')) grow(ctx, source, STATUS.Voices);
    if (skill.id === SKILL.Pierce) {
      if (subtlety(source, 'returning_tide') && once(ctx, source, 'accumulated')) grow(ctx, source, STATUS.Accumulated);
      if (subtlety(source, 'hunter') && once(ctx, source, 'hunter') && chance(ctx, source, 'hunter', 0.12)) gain++;
    }
    if (!gathered && harmonized && (resonance(source, 'long_song') || subtlety(source, 'long_song')) &&
        once(ctx, source, 'long_song') && chance(ctx, source, 'long_song', 0.80)) gain++;
    const wind = active(source, STATUS.WindSelf);
    if (wind && resonance(source, 'wind_boost') && wind.remainingRounds < 6 &&
        once(ctx, source, 'wind_extend') && chance(ctx, source, 'wind_extend', 0.30)) {
      wind.remainingRounds++;
      note(ctx, source, 'wind_extend', '朔风斩延长一回合');
    }
    if (gathered && (resonance(source, 'encore') || subtlety(source, 'refill')) && source.skills.includes(SKILL.Harmony) &&
        chance(ctx, source, 'encore', 0.30)) harmony(ctx, source);
  }
  if (gathered) {
    if (subtlety(source, 'cloud_break') && chance(ctx, source, 'cloud_break', 0.20)) {
      note(ctx, source, 'no_recovery', '无需调息');
    } else {
      source.flags.skipNextAction = true;
      applyStatus(ctx, source, STATUS.Recovery, 2, source.id);
    }
  }
  if (killed && q === 6 && resonance(source, 'hold')) {
    data.wanqiao_held_chime = (data.wanqiao_held_chime ?? 0) + gain;
  } else addChime(ctx, source, gain);
}

function overflowStrike(ctx: BattleContext, source: Unit, skill: SkillDef, primary: Unit, overkill: number, speed: Map<string, number>) {
  if (overkill <= 0 || ctx.state.result) return;
  const ultimate = skill.id === SKILL.Ultimate;
  const legal = poolFor(ctx, source, skill)
    .filter(target => target !== primary)
    .sort((a, b) => (speed.get(b.id) ?? effectiveSpeed(b)) - (speed.get(a.id) ?? effectiveSpeed(a)) || a.slot - b.slot);
  const targets = ultimate ? legal : legal.slice(0, 4);
  if (!targets.length) return;
  const wave = subtlety(source, 'wave_shock') && chance(ctx, source, 'wave_shock', 0.15);
  const amount = Math.floor(overkill * (ultimate ? 1.25 : 1) *
    (subtlety(source, 'cloud_break') ? 1.20 : 1) * (wave ? 1.30 : 1));
  for (const target of targets) {
    if (ctx.state.result) break;
    if (!isStanding(target) || amount <= 0) continue;
    note(ctx, source, 'overflow_damage', '余潮波及', target);
    applySplashDamage(ctx, source, target, amount, DamageKind.Spell);
  }
}

function strike(ctx: BattleContext, source: Unit, skill: SkillDef, targets: Unit[]) {
  const group = skill.id === SKILL.Chorus;
  const pierce = skill.id === SKILL.Pierce;
  const gathered = skill.id === SKILL.Resonate || skill.id === SKILL.Ultimate;
  const q = gathered ? capacity : points(source);
  const s = skillLevelOf(source, skill.id);
  const data = facts(source);
  const harmonized = Boolean(active(source, STATUS.Harmony));
  const speed = new Map(gathered ? poolFor(ctx, source, skill).map(unit => [unit.id, effectiveSpeed(unit)]) : []);
  const magicAttack = effectiveAttrs(source).magicAtk + (subtlety(source, 'listen') ? Math.floor(0.10 * source.level * q) : 0) +
    (gathered ? (data.wanqiao_blood_attack ?? 0) : 0);
  const finalDamageAdd = (active(source, STATUS.Echo)?.stacks ?? 0) *
    Math.floor((subtlety(source, 'star_voice') ? 0.45 : 0.30) * source.level) +
    (active(source, STATUS.Voices)?.stacks ?? 0) * Math.floor(0.30 * source.level);
  const accumulatedCrit = (active(source, STATUS.Accumulated)?.stacks ?? 0) * 0.03;
  const answered = group && Boolean(data.wanqiao_answer);
  if (group) delete data.wanqiao_answer;
  if (gathered) {
    delete data.wanqiao_blood_attack;
    removeStatus(ctx, source, STATUS.Gathered, StatusRemoveReason.Consumed);
  }

  const groupResult = group ? (1 + 0.035 * q) *
    (resonance(source, 'tide') ? 1 + 0.02 * q : 1) *
    (resonance(source, 'solo') && solo(ctx, source) ? 1.03 : 1) : 1;
  const baseResult = groupResult * (!gathered && resonance(source, 'hold') ? 1.04 : 1) *
    (active(source, STATUS.FlowSelf) && data.wanqiao_flow_slow_ally && resonance(source, 'crossing') ? 1.05 : 1);
  const gatheredCrit = !gathered ? 0 :
    (subtlety(source, 'wave_shock') ? 0.05 : 0) + (subtlety(source, 'shake') ? 0.10 : 0) +
    (harmonized && (resonance(source, 'long_song') || subtlety(source, 'long_song')) ? 0.10 : 0);
  const effect = skill.effects[0];
  if (effect?.type !== EffectType.Rule || effect.rule !== 'wanqiao.strike' || !effect.coeff) return;
  const { coeff } = effect;
  const power = evalExpr(effect.power, { source, targets: targets.length, skillLevel: s });
  const hit = (target: Unit, primary: boolean, scale = 1) => {
    const nonPlayer = target.kind !== UnitKind.Player;
    const resultFactor = baseResult * scale *
      (group && primary && resonance(source, 'opening') ? 1.06 : 1);
    const resultPercent = answered ? 115 : pierce && nonPlayer && subtlety(source, 'hunter') ? 108 : undefined;
    const critChanceAdd = accumulatedCrit + gatheredCrit + (pierce
      ? ordinaryCrit[q] + (nonPlayer && subtlety(source, 'keen') ? 0.07 : 0) : 0);
    return resolveStrike(ctx, { source, target, kind: DamageKind.Spell, formula: skill.formula,
      origin: scale === 1 ? DamageOrigin.ActionDirect : DamageOrigin.HookDerived,
      skillId: skill.id, skillLevel: s, coeff, power, targetCount: targets.length,
      resultAddBeforeMitigation: scale === 1 ? finalDamageAdd : 0, isPrimary: primary, resultFactor, resultPercent, critChanceAdd,
      magicAttackAdd: magicAttack - effectiveAttrs(source).magicAtk });
  };

  let killed = false;
  for (const [index, target] of targets.entries()) {
    if (!isStanding(source) || ctx.state.result) break;
    if (!isStanding(target)) continue;
    const settled = hit(target, index === 0);
    if (!settled?.defeated) continue;
    killed = true;
    if (gathered && index === 0) overflowStrike(ctx, source, skill, target, settled.overkill, speed);
  }
  if (pierce && killed && subtlety(source, 'follow_up')) {
    for (const scale of [0.40, 0.20]) {
      if (!isStanding(source) || ctx.state.result) break;
      const target = poolFor(ctx, source, skill).sort((a, b) => a.attrs.hp - b.attrs.hp || a.slot - b.slot)[0];
      if (!target) break;
      note(ctx, source, 'follow_up', '裂云余响', target);
      if (!hit(target, false, scale)?.defeated) break;
    }
  }
  afterStrike(ctx, source, skill, q, killed, harmonized);
}

export function bindWanqiaoBattleRules(ctx: BattleContext): void {
  const units = ctx.state.units.filter(practitioner);
  if (!units.length) return;
  const syncClearTone = () => {
    for (const unit of units) {
      if (!subtlety(unit, 'seal_resist')) continue;
      const current = active(unit, STATUS.ClearTone);
      if (isStanding(unit) && solo(ctx, unit)) {
        if (!current) applyBuff(ctx, unit, unit, STATUS.ClearTone, 1, Math.floor(unit.level * 35 / 100));
      } else if (current) removeStatus(ctx, unit, STATUS.ClearTone, StatusRemoveReason.Consumed);
    }
  };
  ctx.hooks.on(HookName.OnRoundStart, () => {
    syncClearTone();
    if (ctx.state.round !== 1) return;
    for (const unit of units) {
      if (resonance(unit, 'entry') || subtlety(unit, 'entry')) addChime(ctx, unit, 3);
    }
  });
  ctx.hooks.on(HookName.AfterActionWindow, syncClearTone);
  ctx.hooks.on(HookName.OnDeath, syncClearTone);
  ctx.hooks.on(HookName.OnBeforeDown, ({ target }) => {
    if (!target || !practitioner(target)) return;
    setResource(ctx, target, chime, 0);
    delete facts(target).wanqiao_held_chime;
    delete facts(target).wanqiao_blood_attack;
    delete facts(target).wanqiao_answer;
  });
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    for (const unit of units) {
      if (!isStanding(unit)) continue;
      if (facts(unit).wanqiao_held_chime) {
        setResource(ctx, unit, chime, 6);
        delete facts(unit).wanqiao_held_chime;
      }
      if (resonance(unit, 'tide') && points(unit) < capacity)
        setResource(ctx, unit, RAGE, (resourceOf(unit, RAGE)?.current ?? 0) + 5);
    }
  });
}

export function applyWanqiaoRule(ctx: BattleContext, key: string, source: Unit, skill: SkillDef, targets: Unit[]): void {
  switch (key) {
    case 'wanqiao.strike':
      strike(ctx, source, skill, targets);
      break;
    case 'wanqiao.harmony':
      harmony(ctx, source);
      if (skillLevelOf(source, skill.id) >= 70) addChime(ctx, source, 1);
      break;
    case 'wanqiao.support':
      if (targets[0]) support(ctx, source, skill, targets[0]);
      break;
    case 'wanqiao.refill': {
      const missing = capacity - points(source);
      if (subtlety(source, 'blood_saver'))
        facts(source).wanqiao_blood_attack = Math.floor(0.025 * (ctx.currentAction?.paidHpCost ?? 0));
      addChime(ctx, source, missing);
      break;
    }
  }
}
