import { skillCooldownRemaining } from './cooldown.js';
/**
 * 战场查询。standing = 可出手/可被单体选中；板凳宠不算存活，挡不住灭队。
 */
import type { BattleContext } from './context.js';
import { BattlePhase, FailReason, TargetMode, TargetSide } from './enums.js';
import { skillCostsAndConditions } from './requirements.js';
import { skillDomain } from './seal.js';
import { commandSkill, skillOf } from './skills.js';
import { commandPolicyOf, commandRestrictions, skillCanSelfCleanse } from './status.js';
import { statusCandidates } from './status-selection.js';
import { canAttackTarget, poolFor, quoteSkillTargets } from './targeting.js';
import type { CombatV6CommandOptions, Command, CommandPolicyView, CommandQueryMode, SkillId, Unit, UnitId } from './types.js';
import { alliesOf, enemiesOf, isHiddenFrom, unitById } from './unit-query.js';
import { canCollectCommand, isStanding, restRounds, snapshotUnit } from './units.js';

/** The actor has reached its action window after faster units resolved. */
export function commandPolicyView(ctx: BattleContext, unitId: UnitId): CommandPolicyView {
  const statusChangeCounts = new Map<SkillId, Map<UnitId, number>>();
  const options = commandOptions(ctx, unitId, 'current', statusChangeCounts);
  const { units, ...battle } = ctx.state;
  const state = { ...structuredClone(battle), units: units.map(snapshotUnit) };
  return {
    state,
    source: unitById(state, unitId),
    options,
    skills: new Map(ctx.skills),
    statusDefs: new Map(ctx.statusDefs),
    turnOrderIds: [...(ctx.turnOrderIds ?? [])],
    pendingActionIds: new Set(ctx.pendingActionIds),
    statusChangeCounts,
  };
}

/** UI/Host 只读提示。执行期仍由 action 重新裁定并产生正式失败事件。 */
export function commandOptions(
  ctx: BattleContext,
  unitId: UnitId,
  mode: CommandQueryMode,
  statusChangeCounts?: Map<SkillId, Map<UnitId, number>>,
): CombatV6CommandOptions {
  const unit = unitById(ctx.state, unitId);
  const reasons: string[] = [];
  if (ctx.state.phase !== BattlePhase.Command && !statusChangeCounts)
    reasons.push('not-command-phase');
  if (!canCollectCommand(unit, ctx.rules.deferredPlayerCommands))
    reasons.push('unit-cannot-act');
  const enemies = enemiesOf(ctx.state, unit).sort(stableUnitOrder);
  const allies = alliesOf(ctx.state, unit)
    .filter((candidate) => candidate.id !== unit.id)
    .sort(stableUnitOrder);
  const canSubmit = reasons.length === 0;
  const remainingRest = restRounds(unit);
  const offerCommands = canSubmit && (mode === 'preselect' || isStanding(unit));
  const policy = commandPolicyOf(ctx, unit).policy;
  const forcedAttack = policy === 'storedAttack' || policy === 'random';
  const forcedAtSelection = forcedAttack && mode === 'current';
  const blocked = (type: Exclude<Command['type'], 'skill'>) => commandRestrictions(ctx, unit, type)[mode];
  const deferred = ctx.rules.deferredPlayerCommands && unit.kind !== 'npc';
  const prospective = ctx.rules.deferredPlayerCommands && (mode === 'preselect' || deferred)
    ? afterPossibleRevivals(ctx, unitId)
    : undefined;
  // Reuse the live pool unless visibility actually distinguishes selection from execution.
  const hasHiddenTargets = ctx.state.units.some(target => isHiddenFrom(ctx, unit, target));
  const skills = unit.skills.flatMap((skillId) => {
    const original = skillOf(ctx.skills, unit, skillId);
    const skill = commandSkill(ctx.skills, unit, skillId);
    if (!skill) return [];
    const cooldownRemaining = skillCooldownRemaining(unit, skill.id, ctx.state.round);
    const blocked = skill.targetCooldownRounds ? new Map<string, number>() : undefined;
    const currentTargets = poolFor(ctx, unit, skill, 'current', blocked).sort(stableUnitOrder);
    const checkPreselection = mode === 'preselect' || !currentTargets.length;
    let targets = hasHiddenTargets && checkPreselection
      ? poolFor(ctx, unit, skill, 'preselect', mode === 'preselect' ? blocked : undefined).sort(stableUnitOrder) : currentTargets;
    // A current query still reports whether a skill with no live targets can be queued.
    if (prospective && checkPreselection) {
      const additional = poolFor(prospective.ctx, prospective.source, skill, 'preselect', mode === 'preselect' ? blocked : undefined)
        .filter(target => !targets.some(current => current.id === target.id));
      if (additional.length)
        targets = [...targets, ...additional.map(target => unitById(ctx.state, target.id))].sort(stableUnitOrder);
    }
    const currentPlan = quoteSkillTargets(ctx, unit, skill, currentTargets);
    const check = skillCostsAndConditions(ctx, unit, skill, currentPlan.ordinary);
    const quoteFutureTargets = mode === 'preselect' && targets.length !== currentTargets.length &&
      !(skill.targeting.side === TargetSide.Enemy && skill.targeting.mode === TargetMode.Fill);
    const quotePlan = quoteFutureTargets ? quoteSkillTargets(ctx, unit, skill, targets) : currentPlan;
    const quote = quotePlan === currentPlan ? check : skillCostsAndConditions(ctx, unit, skill, quotePlan.ordinary);
    const maxMp = quotePlan.maximum === quotePlan.ordinary ? quote.mpCost
      : skillCostsAndConditions(ctx, unit, skill, quotePlan.maximum).mpCost;
    const restriction = commandRestrictions(ctx, unit, 'skill', skill);
    const executionReasons = [...reasons, ...check.reasons];
    if (!isStanding(unit) && canSubmit) executionReasons.push('unit-cannot-act');
    if (restriction.current) executionReasons.push(restriction.current);
    if (forcedAttack && !skillCanSelfCleanse(ctx, unit, skill)) executionReasons.push('forced-attack');
    const captureFull = skill.capture && ctx.state.units.filter(
      candidate => candidate.flags.capturedBy === unit.id,
    ).length >= skill.capture.capacity;
    if (captureFull) executionReasons.push('capture-capacity');

    // Players can queue through changes to targets or resources. Scripted NPCs still budget their moves.
    const preselectionReasons = [...reasons];
    if (deferred) {
      if (!targets.length) preselectionReasons.push('no-target');
      if (check.reasons.includes('cooldown')) preselectionReasons.push('cooldown');
      if (skill.requirementReason && check.reasons.includes(skill.requirementReason))
        preselectionReasons.push(skill.requirementReason);
      if (skill.requireFullHpCost && check.reasons.includes('hp-requirement'))
        preselectionReasons.push('hp-requirement');
      if (skill.requireCurrentCosts)
        preselectionReasons.push(...check.reasons.filter(reason =>
          reason === FailReason.InsufficientMp || reason.startsWith(FailReason.ResourceRequirement + ':')));
      if (restriction.preselect === 'command-restricted' || restriction.preselect === 'rest') preselectionReasons.push(restriction.preselect);
    } else {
      preselectionReasons.push(...check.reasons.filter(reason => reason !== FailReason.NoTarget || !targets.length));
      if (restriction.preselect) preselectionReasons.push(restriction.preselect);
      if (captureFull) preselectionReasons.push('capture-capacity');
    }
    const displayedTargets = mode === 'preselect' ? targets : currentTargets;
    const statusChange = skill.effects.find(effect => effect.type === 'changeStatuses' && effect.requireCandidates);
    const counts = statusChange && statusChangeCounts ? new Map<UnitId, number>() : undefined;
    if (counts) statusChangeCounts?.set(skillId, counts);
    const targetNotes = statusChange?.type === 'changeStatuses'
      ? Object.fromEntries(displayedTargets.flatMap(target => {
        const candidates = statusCandidates(ctx, target, statusChange.selection,
          { source: unit, skill, transfer: statusChange.change?.operation === 'transfer' });
        counts?.set(target.id, candidates.length);
        const note = candidates
          .map(status => ctx.statusDefs.get(status.id)?.name ?? status.id).join('、');
        return note ? [[target.id, note]] : [];
      }))
      : undefined;
    return [
      {
        skillId,
        ...(skill.id !== skillId ? { resolvedSkillId: skill.id } : {}),
        domain: skillDomain(skill),
        ...(cooldownRemaining ? { cooldownRemaining } : {}),
        ...(blocked?.size ? { targetCooldownRemaining: Object.fromEntries(blocked) } : {}),
        name: original && original.id !== skill.id ? original.name + "（" + skill.name + "）" : skill.name,
        costs: {
          mp: quote.mpCost,
          ...(maxMp > quote.mpCost ? { mpRange: [quote.mpCost, maxMp] as const } : {}),
          hp: quote.hpCost,
          ...(quote.barrierCost ? { barrier: { id: quote.barrierCost.id, name: quote.barrierCost.name } } : {}),
          ...(quote.hpRange ? { hpRange: quote.hpRange } : {}),
          resources: quote.resourceCosts,
        },
        canPreselect: !preselectionReasons.length,
        preselectionReasons,
        canExecuteNow: !executionReasons.length,
        executionReasons,
        selectableTargetIds: displayedTargets.map(target => target.id),
        ...(targetNotes && Object.keys(targetNotes).length ? { targetNotes } : {}),
        targetMode: skill.targeting.mode ?? TargetMode.Explicit,
        targetCount: quotePlan.count,
      },
    ];
  });
  return {
    unitId,
    ...(remainingRest ? { restRounds: remainingRest } : {}),
    canSubmit,
    reasons,
    attackTargetIds: (!offerCommands || blocked('attack')
      ? []
      : enemies
    )
      .filter((target) => canAttackTarget(ctx, unit, target, mode))
      .map((target) => target.id),
    protectTargetIds: (!offerCommands || forcedAtSelection || blocked('protect')
      ? []
      : allies
    ).map((target) => target.id),
    canDefend: offerCommands && !forcedAtSelection && !blocked('defend'),
    canFlee:
      offerCommands &&
      !forcedAtSelection && enemies.length > 0 &&
      !blocked('flee'),
    summonablePets:
      offerCommands &&
      !forcedAtSelection && !blocked('summon') &&
      isStanding(unit) &&
      unit.kind === 'player'
        ? ctx.state.units
            .filter(
              (pet) =>
                pet.kind === 'pet' &&
                pet.ownerId === unit.id &&
                pet.flags.benched &&
                !pet.flags.dead &&
                !pet.flags.escaped,
            )
            .map((pet) => ({
              id: pet.id,
              name: pet.name,
              hp: pet.attrs.hp,
              maxHp: pet.attrs.maxHp,
              mp: pet.attrs.mp,
              maxMp: pet.attrs.maxMp,
            }))
        : [],
    canRecall:
      offerCommands &&
      !forcedAtSelection && !blocked('recall') &&
      isStanding(unit) &&
      unit.kind === 'player' &&
      ctx.state.units.some(
        (pet) =>
          pet.ownerId === unit.id && pet.kind === 'pet' && isStanding(pet),
      ),
    skills,
  };
}

function afterPossibleRevivals(ctx: BattleContext, unitId: UnitId) {
  const canReviveBeforeAction = (candidate: Unit) => candidate.flags.downed && canCollectCommand(candidate, true);
  if (!ctx.state.units.some(canReviveBeforeAction)) return;
  const units = ctx.state.units.map(candidate => canReviveBeforeAction(candidate)
    ? { ...candidate, flags: { ...candidate.flags, downed: false } }
    : candidate);
  const state = { ...ctx.state, units };
  return { ctx: { ...ctx, state }, source: unitById(state, unitId) };
}

function stableUnitOrder(a: Unit, b: Unit): number {
  return a.slot - b.slot || a.id.localeCompare(b.id);
}

/** 场上没有可站立单位即为灭队（倒地、死亡、逃跑、未召唤的板凳宠都不算）。 */
export {
  alliesOf,
  enemiesOf,
  firstEnemy,
  standingUnits,
  teamFled,
  teamWiped,
  tryUnit,
  unitById,
} from './unit-query.js';
