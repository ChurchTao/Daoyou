import { statusesOf } from './effect-instances.js';
import type { BattleContext, BattleReadContext } from './context.js';
import { resolveChance, spendRoundFact } from './chance.js';
import { evalExpr, expressionReferences, skillLevelOf } from './expr.js';
import { DamageKind, HookName, UnitKind } from './enums.js';
import { passiveIds, passiveSkills, skillOf } from './skills.js';
import type { CombatModifier, ExprEnv, ResultModifier, RoundChance, SkillDef, Unit } from './types.js';
import { damageTakenFactor, isStanding } from './units.js';
import { matchesWhen, targetStatusStacks, type WhenScope } from './when.js';

export function bindResultModifiers(ctx: BattleContext): void {
  const hasModifiers = (definition: Pick<SkillDef, 'resultModifiers'>) => !!definition.resultModifiers?.length;
  if (![...ctx.skills.values(), ...ctx.statusDefs.values()].some(hasModifiers) &&
      !ctx.state.units.some(unit => Object.values(unit.skillOverrides).some(hasModifiers))) return;
  for (const [phase, hook] of [['strike', HookName.OnHitCalc], ['heal', HookName.OnHealCalc]] as const) {
    ctx.hooks.on(hook, event => {
      const { source, target, skillId, kind, origin, percentageDamage } = event;
      if (!source || !target || (phase === 'strike' ? event.damage === undefined : event.heal === undefined)) return;
      const matchesHolder = (modifier: ResultModifier, holder: ResultModifier['holder']) =>
        (modifier.phase === phase || (phase === 'strike' && modifier.phase === 'strikeBase')) && modifier.holder === holder;
      const held = (unit: Unit, holder: ResultModifier['holder']) => [
        ...passiveSkills(ctx.skills, unit).flatMap(skill => skill.resultModifiers?.filter(modifier => matchesHolder(modifier, holder)) ?? []),
        ...statusesOf(unit).flatMap(status => ctx.statusDefs.get(status.id)?.resultModifiers?.filter(modifier =>
          matchesHolder(modifier, holder) && (!modifier.applierPassive || ctx.state.units.some(applier =>
            applier.id === status.sourceId && passiveIds(applier).includes(modifier.applierPassive!)))) ?? []),
      // Source-bound instances can share the same definition. Apply an
      // applier-gated aura once, even when several casters qualify.
      ].filter((modifier, index, list) => !modifier.applierPassive || list.indexOf(modifier) === index)
        .map(modifier => ({ modifier, unit }));
      const owner = source.kind === UnitKind.Pet && source.ownerId ? ctx.state.units.find(unit => unit.id === source.ownerId) : undefined;
      const modifiers = [...held(source, 'source'), ...held(target, 'target'), ...(owner ? held(owner, 'sourceOwner') : [])];
      if (!modifiers.length) return;
      const skill = skillId ? skillOf(ctx.skills, source, skillId) : undefined;
      const scope = { source, target, skillId, skill, kind, origin, percentageDamage, isPrimary: event.isPrimary, damage: event.damage, heal: event.heal,
        targetSpellDamageTaken: kind === DamageKind.Spell ? damageTakenFactor(target, kind) : undefined };
      const env = { source, target, skills: ctx.skills, statusDefs: ctx.statusDefs, state: ctx.state,
        actionTargetIds: ctx.currentAction?.targetIds, skillLevel: skillLevelOf(source, skillId ?? ''),
        targets: ctx.currentAction?.targetIds.length ?? 1 };
      const applyModifier = ({ modifier, unit }: typeof modifiers[number]) => {
        if (!matchesWhen(ctx, modifier.when, scope)) return;
        if (!matchesWhen(ctx, modifier.holderWhen, { ...scope, source: unit })) return;
        if (modifier.actionRoll && !rollActionModifier(ctx, source, unit, modifier.actionRoll, env)) return;
        const factor = evalExpr(modifier.factor, modifier.when?.targetStatusStack
          ? { ...env, targetStatusStacks: targetStatusStacks(ctx, modifier.when, target) }
          : env);
        if (modifier.phase === 'strikeBase') event.damage = event.damage! * factor;
        else if (modifier.phase === 'strike') event.damageResultFactor = (event.damageResultFactor ?? 1) * factor;
        else event.heal = event.heal! * factor;
        if (modifier.holder === 'target' && scope.targetSpellDamageTaken !== undefined)
          scope.targetSpellDamageTaken *= factor;
      };
      // A condition that reads spell mitigation needs the target's applied multipliers.
      const afterMitigation: typeof modifiers = [];
      for (const entry of modifiers.sort((a, b) => (a.modifier.order ?? 0) - (b.modifier.order ?? 0))) {
        const { holder, when } = entry.modifier;
        if (kind === DamageKind.Spell && holder !== 'target' && typeof when?.expression === 'string' &&
            expressionReferences(when.expression).includes('targetSpellDamageTaken')) afterMitigation.push(entry);
        else applyModifier(entry);
      }
      afterMitigation.forEach(applyModifier);
    });
  }
}

function rollActionModifier(ctx: BattleContext, source: Unit, holder: Unit, roll: RoundChance, env: ExprEnv): boolean {
  const action = ctx.currentAction;
  if (action?.sourceId !== source.id) return false;
  const marks = action.marks ??= {};
  const key = `modifierRoll:${holder.id}:${roll.branchId}`;
  marks[key] ??= spendRoundFact(ctx, source, roll.roundFactKey) &&
    resolveChance(ctx, roll.branchId, holder, evalExpr(roll.chance, env), source);
  return Boolean(marks[key]);
}

export function combatModifiers(ctx: BattleReadContext, source: Unit, scope: Omit<WhenScope, 'source'> = {}): CombatModifier[] {
  const result: CombatModifier[] = [];
  const auraGroups = new Set<string>();
  for (const owner of ctx.state.units) {
    if (owner.side !== source.side) continue;
    for (const passive of [...passiveSkills(ctx.skills, owner), ...owner.skills.flatMap(id => { const skill = skillOf(ctx.skills, owner, id); return skill ? [skill] : []; })]) {
      for (const modifier of passive.modifiers ?? []) {
        if (modifier.ownedPetAura) {
          if (source.kind !== 'pet' || source.ownerId !== owner.id || !isStanding(owner)) continue;
        } else if (owner.id !== source.id && !modifier.teamAura) continue;
        if (modifier.teamAura && (!isStanding(owner) || auraGroups.has(modifier.teamAura))) continue;
        if (!matchesWhen(ctx, modifier.when, { ...scope, source })) continue;
        if (modifier.teamAura) auraGroups.add(modifier.teamAura);
        result.push(modifier);
      }
    }
  }
  for (const status of statusesOf(source)) {
    for (const modifier of status.snapshotModifiers ?? ctx.statusDefs.get(status.id)?.modifiers ?? [])
      if (matchesWhen(ctx, modifier.when, { ...scope, source })) result.push(modifier);
  }
  return result;
}

export function modifierValue(modifiers: CombatModifier[], key: keyof CombatModifier, source: Unit, target?: Unit, skill?: SkillDef, ctx?: BattleContext): number {
  return modifiers.reduce((sum, modifier) => {
    const value = modifier[key];
    return sum + (typeof value === 'number' || typeof value === 'string'
      ? evalExpr(value, { actionFacts: ctx?.currentAction?.sourceId === source.id ? ctx.currentAction.marks : undefined, actionTargetIds: ctx?.currentAction?.targetIds, skills: ctx?.skills, statusDefs: ctx?.statusDefs, allyPetSkillUnused: ctx?.currentAction?.sourceId === source.id ? ctx.currentAction.allyPetSkillUnused : false, state: ctx?.state, source, target, skillLevel: skill ? source.skillLevels[skill.id] ?? source.level : source.level, targets: 1 }) : 0);
  }, 0);
}

export function isReviveBlocked(ctx: BattleReadContext, target: Unit): boolean {
  return !combatModifiers(ctx, target).some(m => m.ignoreReviveBlock) && statusesOf(target).some(s => ctx.statusDefs.get(s.id)?.blocksRevive);
}

export function sealHitTakenFactor(ctx: Pick<BattleContext, 'skills' | 'statusDefs'>, target: Unit, ignoredKinds: string[] = []): number {
  const factors = [
    ...passiveSkills(ctx.skills, target).map(s => s.innate?.sealHitTakenFactor ?? 1),
    ...statusesOf(target).filter(s => !ignoredKinds.includes(s.kind)).map(s => ctx.statusDefs.get(s.id)?.sealHitTakenFactor ?? 1),
  ];
  return factors.reduce((factor, value) => factor * value, 1);
}
