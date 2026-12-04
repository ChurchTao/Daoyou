/**
 * 战场查询。standing = 可出手/可被单体选中；板凳宠不算存活，挡不住灭队。
 */
import type { BattleContext } from './context.js';
import { BattlePhase, TargetMode, TargetSide } from './enums.js';
import { checkSkillRequirements } from './requirements.js';
import { isDeferredControlReason } from './seal.js';
import { skillOf } from './skills.js';
import { commandBlockReason, commandPolicyOf } from './status.js';
import { costTargets, isUntargetableBy, poolFor, targetCount } from './targeting.js';
import type { CombatV6CommandOptions, Command, CommandQueryMode, Unit, UnitId } from './types.js';
import { alliesOf, enemiesOf, unitById } from './unit-query.js';
import { canCollectCommand, isStanding } from './units.js';

/** UI/Host 只读提示。执行期仍由 action 重新裁定并产生正式失败事件。 */
export function commandOptions(
  ctx: BattleContext,
  unitId: UnitId,
  mode: CommandQueryMode = 'current',
): CombatV6CommandOptions {
  const unit = unitById(ctx.state, unitId);
  const reasons: string[] = [];
  if (ctx.state.phase !== BattlePhase.Command)
    reasons.push('not-command-phase');
  if (!canCollectCommand(unit, ctx.rules.deferredPlayerCommands))
    reasons.push('unit-cannot-act');
  const enemies = enemiesOf(ctx.state, unit).sort(stableUnitOrder);
  const allies = alliesOf(ctx.state, unit)
    .filter((candidate) => candidate.id !== unit.id)
    .sort(stableUnitOrder);
  const canSubmit = reasons.length === 0;
  const policy = commandPolicyOf(ctx, unit).policy;
  const forcedAttack = policy === 'storedAttack' || policy === 'random';
  const forcedAtSelection = forcedAttack && mode === 'current';
  const blocked = (command: Command) => commandBlockReason(ctx, unit, command, mode);
  const skills = unit.skills.flatMap((skillId) => {
    const skill = skillOf(ctx.skills, unit, skillId);
    if (!skill) return [];
    const currentTargets = poolFor(ctx, unit, skill);
    const targets = [...currentTargets];
    if (ctx.rules.deferredPlayerCommands) {
      // A downed player may be revived before this action, including self buffs.
      const units = ctx.state.units.map((candidate) =>
        candidate.flags.downed && canCollectCommand(candidate, true)
          ? { ...candidate, flags: { ...candidate.flags, downed: false } }
          : candidate,
      );
      const prospective = { ...ctx, state: { ...ctx.state, units } };
      const source = units.find((candidate) => candidate.id === unit.id)!;
      for (const target of poolFor(prospective, source, skill)) {
        if (!targets.some((candidate) => candidate.id === target.id))
          targets.push(unitById(ctx.state, target.id));
      }
    }
    targets.sort(stableUnitOrder);
    // A prospective revival permits advance selection. Quote enemy fill skills
    // against the current field; the action prices its resolved targets again.
    const costPool = skill.targeting.side === TargetSide.Enemy &&
      skill.targeting.mode === TargetMode.Fill ? currentTargets : targets;
    const check = checkSkillRequirements(
      ctx,
      unit,
      skill,
      costTargets(ctx, unit, skill, costPool),
    );
    const skillReasons = [...reasons, ...check.reasons];
    if (forcedAttack) skillReasons.push('forced-attack');
    // A seal can mask a separate restriction during execution. Preserve that restriction when preselecting.
    const selectingSealed = mode === 'preselect' && skillReasons.some(reason => reason.startsWith('seal-'));
    if (selectingSealed) {
      const remaining = blocked({ type: 'skill', skillId, targets: [] });
      if (remaining) skillReasons.push(remaining);
    }
    const captureFull =
      !!skill.capture &&
      ctx.state.units.filter(
        (candidate) => candidate.flags.capturedBy === unit.id,
      ).length >= skill.capture.capacity;
    const commandReasons = captureFull
      ? [...skillReasons, 'capture-capacity']
      : skillReasons;
    return [
      {
        skillId,
        ...((unit.cooldowns?.[skillId] ?? 0) > ctx.state.round
          ? { cooldownRemaining: unit.cooldowns![skillId] - ctx.state.round }
          : {}),
        name: skill.name,
        costs: {
          mp: check.mpCost,
          hp: check.hpCost,
          resources: check.resourceCosts,
        },
        ready: ctx.rules.deferredPlayerCommands
          ? canSubmit &&
            !forcedAtSelection && targets.length > 0 &&
            !skillReasons.includes('cooldown') &&
            !skillReasons.includes('command-restricted')
          : commandReasons.length === 0 || (mode === 'preselect' && commandReasons.every(isDeferredControlReason)),
        reasons: [...new Set(commandReasons)],
        selectableTargetIds: targets.map((target) => target.id),
        targetMode: skill.targeting.mode ?? TargetMode.Explicit,
        targetCount: targetCount(unit, skill, 1, ctx),
      },
    ];
  });
  return {
    unitId,
    forcedAttack,
    activeSeals: [...new Set(unit.statuses.flatMap(instance => ctx.statusDefs.get(instance.id)?.sealScope ?? []))],
    canSubmit,
    reasons,
    attackTargetIds: (blocked({
      type: 'attack',
      target: '',
    })
      ? []
      : enemies
    )
      .filter((target) => !isUntargetableBy(ctx, unit, target))
      .map((target) => target.id),
    protectTargetIds: (forcedAtSelection || blocked({
      type: 'protect',
      target: '',
    })
      ? []
      : allies
    ).map((target) => target.id),
    canDefend: canSubmit && !forcedAtSelection && !blocked({ type: 'defend' }),
    canFlee:
      canSubmit &&
      !forcedAtSelection && enemies.length > 0 &&
      !blocked({ type: 'flee' }),
    summonablePets:
      canSubmit &&
      !forcedAtSelection && !blocked({ type: 'summon', petId: '' }) &&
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
      canSubmit &&
      !forcedAtSelection && !blocked({ type: 'recall' }) &&
      isStanding(unit) &&
      unit.kind === 'player' &&
      ctx.state.units.some(
        (pet) =>
          pet.ownerId === unit.id && pet.kind === 'pet' && isStanding(pet),
      ),
    skills,
  };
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
