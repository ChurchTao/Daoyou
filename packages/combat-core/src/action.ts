import { combatModifiers, modifierValue } from './modifiers.js';
import { applyEntryStatuses } from "./status.js"
/**
 * 单次出手结算。按指令类型派发，避免 resolveAction 堆叠成长方法。
 * 这里不出现门派/技能 id 分支。
 */
import { clearBarriers, consumeBarrier } from './barriers.js';
import {
  fillMissingCommand,
  isUnsupported,
  rememberCommand,
} from './commands.js';
import { BUILTIN_SKILL_ID, MIN_HP, NORMAL_ATTACK_COEFF } from './constants.js';
import type { BattleContext } from './context.js';
import { finishPhysicalKillFollowUp, resolveAliveTarget, resolveStrike, settleDeferredRetaliationFatal } from './damage.js';
import { recordHpLoss } from './hp-loss.js';
import { applyEffect, makeEnv } from './effects.js';
import {
  CommandPolicy,
  CommandType,
  DamageKind,
  DamageOrigin,
  EffectType,
  EventType,
  failDetail,
  FailReason,
  HookName,
  oppositeSide,
  ResultReason,
  SkillTag,
  SkipReason,
  StatusFlag,
  StatusRemoveReason,
  TargetMode,
  TargetSide,
  UnitKind,
} from './enums.js';
import { evalExpr } from './expr.js';
import { atLeast } from './math.js';
import { standingUnits } from './unit-query.js';
import { checkSkillRequirements, lowHpBarrier, randomHpSpend, skillCostsAndConditions } from './requirements.js';
import { skillDomain } from './seal.js';
import { commandSkill, invokesAttackSkills, isActiveAttackSkill, isInvokableAttackSkill, skillOf } from './skills.js';
import { commandBlockReason, commandPolicyOf, actionSkipReason, hasStatusFlag, skillCanSelfCleanse } from './status.js';
import { removeStatus } from './status-removal.js';
import { costTargets, isUntargetableBy, poolFor, resolveSkillTargets } from './targeting.js';
import type { Command, SkillDef, Unit } from './types.js';
import {
  canCollectCommand,
  effectiveAttrs,
  effectiveSpeed,
  isActionable,
  isStanding,
  resourceOf,
} from './units.js';
import { consumeWhen, matchesWhen, previousRoundIdle, targetStatusStacks } from './when.js';

/** 防御/保护在锁指令时立刻生效，不必等该单位出手（保护者比被保护者慢时仍能拦刀）。 */
function applyRoundFlags(unit: Unit, command: Command): void {
  unit.flags.defending = command.type === CommandType.Defend;
  unit.flags.protecting =
    command.type === CommandType.Protect ? command.target : undefined;
}

function clearDefensiveFlags(unit: Unit): void {
  unit.flags.defending = false;
  unit.flags.protecting = undefined;
}

function isDefensiveCommand(command: Command | undefined): boolean {
  return !command?.reselectPolicy &&
    (command?.type === CommandType.Defend || command?.type === CommandType.Protect);
}

function forcesAttack(ctx: BattleContext, unit: Unit): boolean {
  const { policy } = commandPolicyOf(ctx, unit);
  return policy === CommandPolicy.StoredAttack || policy === CommandPolicy.Random;
}

export function clearRoundFlags(unit: Unit): void {
  clearDefensiveFlags(unit);
  unit.command = undefined;
  unit.lockedSkillPayment = undefined;
}

/** 当回合速度（含状态加减）排序；后发制人一类 actFirst 插到队列最前。合击未实现。 */
export function turnOrder(ctx: BattleContext): Unit[] {
  return ctx.state.units
    .filter((unit) => canCollectCommand(unit, ctx.rules.deferredPlayerCommands))
    .sort((a, b) => {
      const first =
        Number(hasStatusFlag(ctx, a, StatusFlag.ActFirst)) -
        Number(hasStatusFlag(ctx, b, StatusFlag.ActFirst));
      if (first !== 0) return -first;
      const ds = effectiveSpeed(b) - effectiveSpeed(a);
      if (ds !== 0) return ds;
      if (a.side !== b.side) return a.side - b.side;
      return a.slot - b.slot;
    });
}

/** 未提交的单位在此补指令（超时普攻 / 自动复用 / NPC AI），并点亮防御、保护旗。 */
export function lockCommands(ctx: BattleContext): void {
  for (const unit of ctx.state.units.filter((unit) =>
    canCollectCommand(unit, ctx.rules.deferredPlayerCommands),
  )) {
    let command = unit.command;
    if (!command) {
      command = fillMissingCommand(ctx, unit);
      rememberCommand(ctx, unit, command);
      ctx.emit({ type: EventType.CommandDefaulted, unitId: unit.id, command });
    }
    if (!command.reselectPolicy && isActionable(unit) && !unit.flags.skipNextAction &&
      !forcesAttack(ctx, unit) &&
      !commandBlockReason(ctx, unit, command)) applyRoundFlags(unit, command);
    else clearDefensiveFlags(unit);
  }
}

export type DefensivePreparation = 'opened' | 'ready' | 'completed';

/** Commit defensive effects before attacks; ordinary action-window tails keep their speed slots. */
export function prepareDefensiveCommands(ctx: BattleContext, order: Unit[], afterAction?: () => void): Map<string, DefensivePreparation> {
  const prepared = new Map<string, DefensivePreparation>();
  const defenders = order.filter(unit => isActionable(unit) && !unit.command?.reselectPolicy &&
    isDefensiveCommand(unit.command) && !forcesAttack(ctx, unit));
  // Set preliminary flags as a batch so cancelled protectors cannot intercept earlier effects.
  for (const unit of defenders) {
    if (ctx.state.result) break;
    prepared.set(unit.id, 'opened');
    ctx.hooks.emit(HookName.BeforeActionWindow, { source: unit });
    if (ctx.state.result) break;
    if (!isActionable(unit) || unit.flags.skipNextAction || actionSkipReason(ctx, unit) || forcesAttack(ctx, unit)) {
      clearDefensiveFlags(unit);
      continue;
    }
    if (!runBeforeAction(ctx, unit)) {
      prepared.set(unit.id, 'completed');
      continue;
    }
    prepared.set(unit.id, 'ready');
    const command = unit.command;
    if (command && isDefensiveCommand(command) && !commandBlockReason(ctx, unit, command))
      applyRoundFlags(unit, command);
    else clearDefensiveFlags(unit);
  }
  for (const unit of defenders) {
    if (ctx.state.result) break;
    const preparation = prepared.get(unit.id);
    if (preparation === 'completed') continue;
    if (!isActionable(unit)) {
      clearDefensiveFlags(unit);
      prepared.set(unit.id, 'completed');
    } else if (isDefensiveCommand(unit.command) && !forcesAttack(ctx, unit)) {
      // Earlier defensive effects can both apply and remove seals.
      prepared.set(unit.id, 'completed');
      if (beginAction(ctx, unit, preparation === 'ready')) {
        if (isDefensiveCommand(unit.command)) resolveStartedAction(ctx, unit);
        else prepared.set(unit.id, 'ready'); // A rewritten attack belongs at its speed slot.
      }
    } else clearDefensiveFlags(unit);
    afterAction?.();
  }
  return prepared;
}

/** A terminal battle closes early-opened windows without running their data effects. */
export function cancelDefensiveWindow(ctx: BattleContext, unit: Unit): void {
  ctx.hooks.emit(HookName.AfterActionWindow, { source: unit, cancelled: true });
}

export function resolveAction(ctx: BattleContext, unit: Unit, prepared?: DefensivePreparation): void {
  const previousHostileAction = ctx.hostileAction;
  ctx.hostileAction = { sourceId: unit.id, interceptedTargetIds: [] };
  const previousAfterCommand = ctx.afterCommand;
  ctx.afterCommand = [];
  if (!prepared) ctx.hooks.emit(HookName.BeforeActionWindow, { source: unit });
  try {
    if (isActionable(unit) && prepared !== 'completed' &&
      beginAction(ctx, unit, prepared === 'ready')) resolveStartedAction(ctx, unit);
  } finally {
    ctx.hooks.emit(HookName.AfterActionWindow, { source: unit });
    settleDeferredRetaliationFatal(ctx, unit);
    const settlements = ctx.afterCommand;
    ctx.afterCommand = undefined;
    try {
      for (const settle of settlements) settle();
    } finally {
      ctx.afterCommand = previousAfterCommand;
    }
    ctx.checkEnd();
    ctx.hostileAction = previousHostileAction;
  }
}

function runBeforeAction(ctx: BattleContext, unit: Unit): boolean {
  const skip = ctx.hooks.emit(HookName.BeforeAction, { source: unit });
  if (skip?.cancelled) {
    clearDefensiveFlags(unit);
    ctx.emit({
      type: EventType.ActionSkip,
      unitId: unit.id,
      reason: SkipReason.Hook,
    });
    return false;
  }
  return true;
}

function consumeActionSeals(ctx: BattleContext, unit: Unit): void {
  for (const status of [...unit.statuses]) {
    if (ctx.statusDefs.get(status.id)?.consumeOnSkippedAction)
      removeStatus(ctx, unit, status.id, StatusRemoveReason.Consumed, status.sourceId);
  }
}

function beginAction(ctx: BattleContext, unit: Unit, beforeActionCompleted = false): boolean {

  // 横扫等「休息一回合」：跳过的是下一回合，不是当回合剩余出手。
  if (unit.flags.skipNextAction) {
    (unit.combatFacts ??= {}).lastRestRound = ctx.state.round;
    unit.flags.skipNextAction = false;
    consumeActionSeals(ctx, unit);
    clearDefensiveFlags(unit);
    ctx.emit({
      type: EventType.ActionSkip,
      unitId: unit.id,
      reason: SkipReason.Rest,
    });
    return false;
  }

  const selected = unit.command?.type === CommandType.Skill ? skillOf(ctx.skills, unit, unit.command.skillId) : undefined;
  const selfCleanse = selected && skillCanSelfCleanse(ctx, unit, selected) && unit.skills.includes(selected.id) &&
    !skillCostsAndConditions(ctx, unit, selected, [unit]).reasons.length &&
    !commandBlockReason(ctx, unit, unit.command!) ? selected : undefined;
  const skipReason = actionSkipReason(ctx, unit, selfCleanse);
  if (skipReason) {
    consumeActionSeals(ctx, unit);
    clearDefensiveFlags(unit);
    ctx.emit({
      type: EventType.ActionSkip,
      unitId: unit.id,
      reason: skipReason,
    });
    return false;
  }

  const reselectPolicy = unit.command?.reselectPolicy;
  if (!selfCleanse && !reselectPolicy) applyCommandPolicy(ctx, unit);

  if (!beforeActionCompleted && !runBeforeAction(ctx, unit)) return false;

  if (reselectPolicy && unit.command?.reselectPolicy === reselectPolicy) {
    // A paid alternative was fixed when this command was accepted. Rechecking
    // it must not replace a destroyed barrier with an HP payment or another action.
    const command = unit.lockedSkillPayment ? undefined : ctx.rules.reselectCommand?.(ctx, unit, reselectPolicy);
    if (command) rememberCommand(ctx, unit, command);
    applyCommandPolicy(ctx, unit);
  }
  const command = unit.command;
  if (!command) {
    clearDefensiveFlags(unit);
    ctx.emit({
      type: EventType.ActionSkip,
      unitId: unit.id,
      reason: SkipReason.NoCommand,
    });
    return false;
  }

  const restriction = commandBlockReason(ctx, unit, command);
  if (restriction) {
    clearDefensiveFlags(unit);
    if (restriction === 'stealth-spell') fallbackToAttack(ctx, unit, [unit.lastTargetId ?? ''], restriction);
    else ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: restriction });
    return false;
  }
  if (command.type === CommandType.Skill && !selfCleanse) randomizeSkillTarget(ctx, unit, command);
  applyRoundFlags(unit, command);
  return true;
}

function resolveStartedAction(ctx: BattleContext, unit: Unit): void {
  const command = unit.command;
  if (!command) return;

  if (
    command.type === CommandType.Defend ||
    command.type === CommandType.Protect
  ) {
    ctx.emit({ type: EventType.ActionStart, unitId: unit.id, command });
    clearAttackMemory(unit);
    if (command.type === CommandType.Defend)
      ctx.hooks.emit(HookName.AfterDefend, { source: unit, target: unit });
    return;
  }

  if (isUnsupported(command)) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: failDetail(FailReason.Unsupported, command.type),
    });
    return;
  }

  const handler = commandHandlers[command.type];
  handler?.(ctx, unit, command);
}

const commandHandlers: Partial<
  Record<
    Command['type'],
    (ctx: BattleContext, unit: Unit, command: Command) => void
  >
> = {
  flee: (ctx, unit) => {
    ctx.emit({
      type: EventType.ActionStart,
      unitId: unit.id,
      command: { type: CommandType.Flee },
    });
    resolveFlee(ctx, unit);
  },
  summon: (ctx, unit, command) => {
    if (command.type !== CommandType.Summon) return;
    ctx.emit({ type: EventType.ActionStart, unitId: unit.id, command });
    resolveSummon(ctx, unit, command.petId);
  },
  recall: (ctx, unit) => {
    clearAttackMemory(unit);
    ctx.emit({
      type: EventType.ActionStart,
      unitId: unit.id,
      command: { type: CommandType.Recall },
    });
    for (const pet of ctx.state.units)
      if (
        pet.kind === UnitKind.Pet &&
        pet.ownerId === unit.id &&
        isStanding(pet)
      )
        recallPet(ctx, unit, pet);
  },
  skill: (ctx, unit, command) => {
    if (command.type !== CommandType.Skill) return;
    resolveSkillCommand(ctx, unit, command.skillId, command.targets);
  },
  attack: (ctx, unit, command) => {
    if (command.type !== CommandType.Attack) return;
    const { policy } = commandPolicyOf(ctx, unit);
    resolvePhysicalAttack(
      ctx,
      unit,
      command.target,
      policy === CommandPolicy.Random || policy === CommandPolicy.RandomAttackTarget || policy === CommandPolicy.RandomNormalAttackTarget,
    );
  },
};

/** 后发：强制普攻锁定目标并抢先；混乱：随机打场上存活单位（含队友）。 */
function applyCommandPolicy(ctx: BattleContext, unit: Unit): void {
  const { policy, storedTargetId } = commandPolicyOf(ctx, unit);
  if (policy === CommandPolicy.StoredAttack) {
    const target = resolveAliveTarget(
      ctx,
      unit,
      storedTargetId ?? unit.lastTargetId,
    );
    if (target) {
      unit.command = { type: CommandType.Attack, target: target.id };
      unit.lastTargetId = target.id;
    }
    return;
  }
  if (policy === CommandPolicy.Random) {
    const pool = randomAttackPool(ctx, unit).filter(target => !isUntargetableBy(ctx, unit, target));
    if (pool.length === 0) {
      unit.command = undefined;
      return;
    }
    const pick = pool[Math.floor(ctx.rng.next() * pool.length)];
    unit.command = { type: CommandType.Attack, target: pick.id };
    return;
  }
  if (policy === CommandPolicy.RandomAttackTarget || policy === CommandPolicy.RandomNormalAttackTarget) {
    const command = unit.command;
    const physical =
      command?.type === CommandType.Attack ||
      (policy === CommandPolicy.RandomAttackTarget && command?.type === CommandType.Skill &&
        Boolean(
          skillOf(ctx.skills, unit, command.skillId)?.tags.includes(
            SkillTag.Physical,
          ),
        ));
    if (!physical) return;
    const pool = randomAttackPool(ctx, unit);
    if (pool.length === 0) return;
    const pick = pool[Math.floor(ctx.rng.next() * pool.length)];
    unit.lastTargetId = pick.id;
    unit.command =
      command.type === CommandType.Attack
        ? { ...command, target: pick.id }
        : {
            ...command,
            targets: [
              pick.id,
              ...command.targets.filter((id) => id !== pick.id),
            ],
          };
  }
}

function randomizeSkillTarget(ctx: BattleContext, unit: Unit, command: Extract<Command, { type: 'skill' }>): void {
  if (!unit.statuses.some(status => ctx.statusDefs.get(status.id)?.randomSkillTargets)) return;
  const skill = skillOf(ctx.skills, unit, command.skillId);
  if (!skill || skillDomain(skill) === 'other' || skill.targeting.side === TargetSide.Self ||
      skill.targeting.mode === TargetMode.All || skill.targeting.mode === TargetMode.Random) return;
  const pool = poolFor(ctx, unit, skill);
  if (pool.length <= 1) return;
  const pick = pool[Math.floor(ctx.rng.next() * pool.length)]!;
  if (command.targets[0] && command.targets[0] !== pick.id)
    ctx.emit({ type: EventType.Retarget, unitId: unit.id, from: command.targets[0], to: pick.id });
  unit.command = { ...command, targets: [pick.id, ...command.targets.slice(1).filter(id => id !== pick.id)] };
}

function randomAttackPool(ctx: BattleContext, unit: Unit): Unit[] {
  return ctx.state.units
    .filter((candidate) => candidate.id !== unit.id && isStanding(candidate))
    .sort((a, b) => a.slot - b.slot || a.id.localeCompare(b.id));
}

function pickRandomAttackTarget(
  ctx: BattleContext,
  unit: Unit,
): Unit | undefined {
  const pool = randomAttackPool(ctx, unit);
  return pool.length > 0
    ? pool[Math.floor(ctx.rng.next() * pool.length)]
    : undefined;
}

function resolvePhysicalAttack(
  ctx: BattleContext,
  unit: Unit,
  targetId: string,
  allowAlly = false,
): void {
  const direct = ctx.state.units.find((candidate) => candidate.id === targetId);
  const target =
    allowAlly && direct && direct.id !== unit.id && isStanding(direct)
      ? direct
      : resolveAliveTarget(ctx, unit, targetId);
  if (!target) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.NoTarget,
    });
    return;
  }
  ctx.currentAction = {
    normalTargetIds: [target.id],
    initialOwnedStatusKindsByTarget: Object.fromEntries(ctx.state.units.map(target => [target.id, target.statuses.filter(s => s.sourceId === unit.id).map(s => s.kind)])),
    initialSourceStatusIds: unit.statuses.map(s => s.id),
    skillId: BUILTIN_SKILL_ID.Attack,
    sourceId: unit.id,
    primaryTargetId: target.id,
    targetIds: [target.id],
    resourceGains: {},
    hpRestoreGains: {},
    impactDamageByTarget: {},
    initialStatusIdsByTarget: {
      [target.id]: target.statuses.map((status) => status.id),
    },
    initialStatusKindsByTarget: {
      [target.id]: target.statuses.map((status) => status.kind),
    },
    failed: false,
  };
  ctx.emit({
    type: EventType.ActionStart,
    unitId: unit.id,
    command: { type: CommandType.Attack, target: target.id },
  });
  const strike = {
    source: unit,
    target,
    kind: DamageKind.Physical,
    coeff: NORMAL_ATTACK_COEFF,
    power: 0,
    skillId: BUILTIN_SKILL_ID.Attack,
    isPrimary: true,
    checkHit: true,
  };
  ctx.currentAction.physicalSegments = [strike];
  resolveStrike(ctx, strike);
  finishPhysicalKillFollowUp(ctx, unit);
  consumeDamagingActionStatuses(ctx, unit);
  ctx.hooks.emit(HookName.AfterAction, {
    source: unit,
    target,
    skillId: BUILTIN_SKILL_ID.Attack,
    kind: DamageKind.Physical,
    isPrimary: true,
    hpDamage: ctx.currentAction.primaryHpDamage ?? 0,
    origin: DamageOrigin.ActionDirect,
  });
  consumeDamageFactorStatuses(ctx, unit);
  rememberAttack(ctx, unit, DamageKind.Physical);
  ctx.currentAction = undefined;
}

/** 替换出战宠：场上同主人宠收回板凳；死亡宠不能再召。 */
function resolveSummon(ctx: BattleContext, unit: Unit, petId: string): void {
  const pet = ctx.state.units.find((u) => u.id === petId);
  if (!pet || pet.kind !== UnitKind.Pet || pet.ownerId !== unit.id) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.SummonInvalid,
    });
    return;
  }
  if (pet.flags.dead) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.SummonDead,
    });
    return;
  }
  if (isStanding(pet)) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.SummonAlreadyOut,
    });
    return;
  }
  clearAttackMemory(unit);
  for (const other of ctx.state.units) {
    if (
      other.kind === UnitKind.Pet &&
      other.ownerId === unit.id &&
      !other.flags.benched
    ) {
      recallPet(ctx, unit, other);
    }
  }
  pet.flags.benched = false;
  pet.entryRound = ctx.state.round;
  pet.spellActionsSinceEntry = 0;
  applyEntryStatuses(ctx, pet);
  ctx.emit({ type: EventType.PetSummoned, unitId: unit.id, petId: pet.id });
  ctx.hooks.emit(HookName.OnPetSummoned, { source: unit, target: pet, petEntryKind: 'switch' });
}

function recallPet(ctx: BattleContext, owner: Unit, pet: Unit): void {
  pet.flags.benched = true;
  pet.flags.reviveAtRound = undefined;
  clearRoundFlags(pet);
  for (const status of [...pet.statuses])
    if (!ctx.statusDefs.get(status.id)?.persistWhenBenched)
      removeStatus(ctx, pet, status.id, StatusRemoveReason.Recalled);
  clearBarriers(ctx, pet);
  ctx.emit({ type: EventType.PetRecalled, unitId: owner.id, petId: pet.id });
}

function resolveFlee(ctx: BattleContext, unit: Unit): void {
  const chance = ctx.rules.formulas.fleeChance(
    unit,
    standingUnits(ctx.state, oppositeSide(unit.side)),
  );
  if (!ctx.rng.chance(chance)) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.FleeFailed,
    });
    return;
  }
  unit.flags.escaped = true;
  unit.command = undefined;
  ctx.emit({ type: EventType.UnitEscaped, unitId: unit.id });
  for (const pet of ctx.state.units) {
    if (pet.kind !== UnitKind.Pet || pet.ownerId !== unit.id || pet.flags.dead)
      continue;
    pet.flags.escaped = true;
    pet.command = undefined;
    ctx.emit({ type: EventType.UnitEscaped, unitId: pet.id });
  }
  ctx.checkEnd(ResultReason.Flee);
}

function resolveSkillCommand(
  ctx: BattleContext,
  unit: Unit,
  skillId: string,
  targets: string[],
): void {
  const skill = commandSkill(ctx.skills, unit, skillId);
  if (!skill) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: failDetail(FailReason.UnknownSkill, skillId),
    });
    return;
  }
  if (skill.tags.includes(SkillTag.Passive)) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.PassiveNotCastable,
    });
    return;
  }
  resolveSkill(
    ctx,
    unit,
    skill,
    skill.id === skillId ? targets : [],
    commandPolicyOf(ctx, unit).policy === CommandPolicy.RandomAttackTarget &&
      skill.tags.includes(SkillTag.Physical)
      ? targets[0]
      : undefined,
  );
}

type ResolvedSkillTargets = { targets: Unit[]; normalTargetIds: string[] };

/** A triggered cast pays ordinary costs and respects eligibility without taking a turn. */
export function invokeSkill(ctx: BattleContext, unit: Unit, skillId: string, targets: Unit[]): void {
  if (!isStanding(unit) || unit.flags.skipNextAction || ctx.state.result) return;
  const skill = skillOf(ctx.skills, unit, skillId);
  if (!skill || skill.tags.includes(SkillTag.Passive) || !unit.skills.includes(skillId)) return;
  const normalTargetIds: string[] = [];
  const resolved = resolveSkillTargets(ctx, unit, skill, targets.map(target => target.id), undefined, normalTargetIds);
  if (checkSkillRequirements(ctx, unit, skill, resolved).reasons.length) return;
  ctx.invokedSkillDepth = (ctx.invokedSkillDepth ?? 0) + 1;
  try {
    resolveSkill(ctx, unit, skill, resolved.map(target => target.id), undefined, { targets: resolved, normalTargetIds });
  } finally {
    ctx.invokedSkillDepth -= 1;
  }
}

function resolveSkill(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  targetIds: string[],
  forcedPrimaryId?: string,
  resolved?: ResolvedSkillTargets,
): void {
  const previousAction = ctx.currentAction;
  ctx.currentAction = undefined;
  try {
    resolveSkillAction(ctx, unit, skill, targetIds, forcedPrimaryId, resolved);
  } finally {
    ctx.currentAction = previousAction;
  }
}

/** Each invoked skill keeps the ordinary resolution pipeline and an independent action scope. */
export function invokeAttackSkills(ctx: BattleContext, unit: Unit, parent: SkillDef, targets: Unit[]): void {
  if (ctx.invokingAttackSkills) return;
  const skills = [...new Set(unit.skills)].flatMap(id => {
    const skill = skillOf(ctx.skills, unit, id);
    return skill && skill.id !== parent.id && isInvokableAttackSkill(skill) ? [skill] : [];
  });
  for (let i = skills.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rng.next() * (i + 1));
    [skills[i], skills[j]] = [skills[j]!, skills[i]!];
  }
  let primaryId = targets[0]?.id;
  ctx.invokingAttackSkills = true;
  try {
    for (const skill of skills) {
      if (!isStanding(unit) || ctx.state.result) break;
      const pool = poolFor(ctx, unit, skill);
      const primary = pool.find(target => target.id === primaryId) ?? pool[0];
      if (!primary) break;
      if (primaryId && primary.id !== primaryId)
        ctx.emit({ type: EventType.Retarget, unitId: unit.id, from: primaryId, to: primary.id });
      primaryId = primary.id;
      const normalTargetIds: string[] = [];
      const preview = { ...ctx, currentAction: undefined };
      const resolved = resolveSkillTargets(preview, unit, skill, [primary.id], undefined, normalTargetIds);
      const check = checkSkillRequirements(preview, unit, skill, resolved);
      if (check.reasons.length) {
        if (check.reasons.every(reason => reason === 'cooldown' || reason === 'skill-condition')) continue;
        // Failed child eligibility stops the sequence without converting it to a normal attack.
        const previousAction = ctx.currentAction;
        ctx.currentAction = undefined;
        try {
          ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: check.reasons[0]! });
        } finally {
          ctx.currentAction = previousAction;
        }
        break;
      }
      const uses = unit.skillUses?.[skill.id] ?? 0;
      resolveSkill(ctx, unit, skill, [primary.id], undefined, { targets: resolved, normalTargetIds });
      if ((unit.skillUses?.[skill.id] ?? 0) === uses) break;
    }
  } finally {
    ctx.invokingAttackSkills = false;
  }
}

function resolveSkillAction(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  targetIds: string[],
  forcedPrimaryId?: string,
  resolved?: ResolvedSkillTargets,
): void {
  if (!unit.skills.includes(skill.id) && !unit.passives.includes(skill.id)) {
    ctx.emit({
      type: EventType.ActionFailed,
      unitId: unit.id,
      reason: FailReason.SkillNotKnown,
    });
    return;
  }

  if (skill.targeting.reserveExtraCost && unit.attrs.mp < checkSkillRequirements(ctx, unit, skill, costTargets(ctx, unit, skill)).mpCost) {
    fallbackToAttack(ctx, unit, targetIds, FailReason.InsufficientMp);
    return;
  }
  const normalTargetIds: string[] = resolved?.normalTargetIds ?? [];
  const targets = resolved?.targets ?? resolveSkillTargets(
    ctx,
    unit,
    skill,
    targetIds,
    forcedPrimaryId,
    normalTargetIds,
  );
  const env = { ...makeEnv(unit, skill, targets), actionInitialSpeed: effectiveSpeed(unit) };
  const locked = !ctx.invokedSkillDepth && !ctx.invokingAttackSkills && unit.lockedSkillPayment;
  const { mpCost, hpCost, hpRange, barrierCost, resourceCosts, reasons } = checkSkillRequirements(
    ctx,
    unit,
    skill,
    targets,
    locked && locked.skillId === skill.id ? locked.payment : undefined,
  );

  if (targets.length === 0) {
    if (skill.failWithoutFallback || skill.capture || skill.targeting.requireRevivable || skill.targeting.requireKind) {
      ctx.emit({
        type: EventType.ActionFailed,
        unitId: unit.id,
        reason: FailReason.NoTarget,
      });
      return;
    }
    fallbackToAttack(ctx, unit, targetIds, FailReason.NoTarget);
    return;
  }

  if (reasons.includes(FailReason.BarrierCostLost)) {
    ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: FailReason.BarrierCostLost });
    return;
  }

  if (reasons.includes('cooldown')) {
    ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: 'cooldown' });
    return;
  }
  const conditionReason = skill.requirementReason ?? 'skill-condition';
  if (reasons.includes(conditionReason) || reasons.includes('skill-condition')) {
    ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: reasons.includes(conditionReason) ? conditionReason : 'skill-condition' });
    return;
  }
  if (reasons.includes(FailReason.HpRequirement)) {
    if (skill.requireHpRatio !== undefined && !skill.randomHpCost) fallbackToAttack(ctx, unit, targetIds, FailReason.HpRequirement);
    else ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: FailReason.HpRequirement });
    return;
  }
  if (skill.forbidRevivedRound && unit.flags.revivedRound === ctx.state.round) {
    ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: FailReason.RevivedThisRound });
    return;
  }
  const missingResource = skill.resourceRequirements?.find(
    (requirement) =>
      (resourceOf(unit, requirement.resourceId)?.current ?? 0) <
      requirement.min,
  );
  if (missingResource) {
    fallbackToAttack(
      ctx,
      unit,
      targetIds,
      failDetail(FailReason.ResourceRequirement, missingResource.resourceId),
    );
    return;
  }
  const missingCost = resourceCosts.find(
    (cost) => (resourceOf(unit, cost.resourceId)?.current ?? 0) < cost.amount,
  );
  if (missingCost) {
    if (skill.failWithoutFallback) {
      ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason: failDetail(FailReason.ResourceRequirement, missingCost.resourceId) });
      return;
    }
    fallbackToAttack(
      ctx,
      unit,
      targetIds,
      failDetail(FailReason.ResourceRequirement, missingCost.resourceId),
    );
    return;
  }
  if (unit.attrs.mp < mpCost) {
    if (skill.failWithoutFallback || skill.capture || skill.targeting.requireRevivable || skill.targeting.requireKind) {
      ctx.emit({
        type: EventType.ActionFailed,
        unitId: unit.id,
        reason: FailReason.InsufficientMp,
      });
      return;
    }
    fallbackToAttack(ctx, unit, targetIds, FailReason.InsufficientMp);
    return;
  }

  ctx.currentAction = {
    normalTargetIds,
    initialOwnedStatusKindsByTarget: Object.fromEntries(ctx.state.units.map(target => [target.id, target.statuses.filter(s => s.sourceId === unit.id).map(s => s.kind)])),
    initialSourceStatusIds: unit.statuses.map(s => s.id),
    initialHpRatio: unit.attrs.hp / unit.attrs.maxHp,
    previousRoundIdle: previousRoundIdle(unit, ctx.state.round),
    killedTargetIds: [],
    skillId: skill.id,
    sourceId: unit.id,
    primaryTargetId: targets[0]?.id,
    requestedPrimaryId: !ctx.invokedSkillDepth && !ctx.invokingAttackSkills &&
      unit.command?.type === CommandType.Skill && unit.command.skillId === skill.id
      ? unit.command.targets[0] : undefined,
    targetIds: targets.map((t) => t.id),
    resourceGains: {},
    hpRestoreGains: {},
    impactDamageByTarget: {},
    initialStatusIdsByTarget: Object.fromEntries(
      targets.map((target) => [
        target.id,
        target.statuses.map((status) => status.id),
      ]),
    ),
    initialStatusKindsByTarget: Object.fromEntries(
      targets.map((target) => [
        target.id,
        target.statuses.map((status) => status.kind),
      ]),
    ),
    failed: false,
  };
  // 本次行动同步结算；准备阶段完成后，再把日志里的目标列表收束为实际出手名单。
  const actionCommand: Command = { type: CommandType.Skill, skillId: skill.id, targets: targets.map(t => t.id) };
  ctx.emit({ type: EventType.ActionStart, unitId: unit.id, command: actionCommand, ...(skill.showActionName ? { skillName: skill.name } : {}) });

  let settledMpCost = mpCost;
  if (skill.preparation) {
    applyDeclaredEffects(ctx, unit, skill, skill.preparation.effects, targets, targetIds, env);
    const count = Math.max(1, Math.floor(evalExpr(skill.preparation.targetCount, { ...env, state: ctx.state })));
    targets.splice(count);
    normalTargetIds.splice(count);
    env.targets = targets.length;
    ctx.currentAction.targetIds = targets.map(t => t.id);
    actionCommand.targets = [...ctx.currentAction.targetIds];
    // 准备阶段只缩小候选集合，预检的最高标价保证不会在自损后才发现蓝不足。
    settledMpCost = checkSkillRequirements(ctx, unit, skill, targets).mpCost;
  }

  const waiverChance = skill.capture ? 0 : Math.max(0, ...unit.passives.map(
    (id) => skillOf(ctx.skills, unit, id)?.innate?.mpCostWaiverChance ?? 0,
  ));
  const waiveMp = settledMpCost > 0 && waiverChance > 0 && ctx.rng.chance(waiverChance);
  if (settledMpCost > 0 && !waiveMp) {
    unit.attrs.mp -= settledMpCost;
    ctx.currentAction.paidMpCost = settledMpCost;
    ctx.emit({
      type: EventType.MpCost,
      unitId: unit.id,
      amount: settledMpCost,
      mpAfter: unit.attrs.mp,
    });
  }
  if (skill.requireHpRatio !== undefined && (ctx.currentAction.initialHpRatio ?? 0) < skill.requireHpRatio) {
    const barrier = lowHpBarrier(ctx, unit, skill);
    if (barrier) consumeBarrier(ctx, unit, barrier);
  }
  if (barrierCost) {
    consumeBarrier(ctx, unit, barrierCost.id);
    ctx.currentAction.paidBarrierId = barrierCost.id;
  }
  const randomCost = skill.randomHpCost;
  const spend = randomCost && hpRange
    ? randomHpSpend(unit, randomCost.basis, randomCost.minPercent +
      Math.floor(ctx.rng.next() * (randomCost.maxPercent - randomCost.minPercent + 1)))
    : Math.min(atLeast(0, unit.attrs.hp - MIN_HP), hpCost);
  if (spend > 0) {
    unit.attrs.hp -= spend;
    ctx.currentAction.paidHpCost = spend;
    recordHpLoss(ctx, unit, spend);
    ctx.emit({
      type: EventType.HpCost,
      unitId: unit.id,
      amount: spend,
      hpAfter: unit.attrs.hp,
    });
  }
  for (const cost of resourceCosts) {
    if (cost.amount <= 0) continue;
    const resource = resourceOf(unit, cost.resourceId)!;
    const before = resource.current;
    resource.current -= cost.amount;
    ctx.emit({
      type: EventType.ResourceChanged,
      sourceId: unit.id,
      unitId: unit.id,
      resourceId: resource.id,
      before,
      after: resource.current,
    });
  }

  ctx.hooks.emit(HookName.BeforeSkillEffects, { source: unit, target: targets[0], skillId: skill.id });
  for (const status of unit.statuses) {
    if (ctx.statusDefs.get(status.id)?.consumeBeforeSkills?.some(tag => skill.tags.includes(tag)))
      removeStatus(ctx, unit, status.id, StatusRemoveReason.Consumed, status.sourceId);
  }
  ctx.currentAction.initialSourceAttrs = effectiveAttrs(unit);
  ctx.currentAction.initialSourceFacts = { ...unit.combatFacts };

  // Lock before the effects: one group spell/repeat shares the same decision,
  // while invoked child skills each enter their own paid action scope.
  if (unit.kind === UnitKind.Pet || unit.combatFacts?.isBeast === 1) {
    ctx.currentAction.allyPetSkillUnused = !ctx.state.units.some(ally =>
      ally.side === unit.side && (ally.kind === UnitKind.Pet || ally.combatFacts?.isBeast === 1) &&
      ally.skillsUsedThisRound?.round === ctx.state.round &&
      ally.skillsUsedThisRound.skillIds.includes(skill.id));
    if (unit.skillsUsedThisRound?.round !== ctx.state.round)
      unit.skillsUsedThisRound = { round: ctx.state.round, skillIds: [] };
    if (!unit.skillsUsedThisRound.skillIds.includes(skill.id))
      unit.skillsUsedThisRound.skillIds.push(skill.id);
    env.allyPetSkillUnused = ctx.currentAction.allyPetSkillUnused;
  }

  if (skill.capture) {
    const target = targets[0]!;
    const chance = Math.max(
      0,
      Math.min(1, evalExpr(skill.capture.chance, env)),
    );
    const success = ctx.rng.chance(chance);
    ctx.emit({
      type: EventType.ChanceResolved,
      branchId: skill.id,
      sourceId: unit.id,
      targetId: target.id,
      chance,
      success,
    });
    if (success) {
      target.flags.benched = true;
      target.flags.capturedBy = unit.id;
      clearRoundFlags(target);
      ctx.emit({
        type: EventType.UnitCaptured,
        unitId: unit.id,
        targetId: target.id,
        generationSeed: Math.floor(ctx.rng.next() * 0x7fffffff),
      });
      ctx.checkEnd();
    } else {
      ctx.emit({
        type: EventType.ActionFailed,
        unitId: unit.id,
        reason: FailReason.CaptureFailed,
      });
    }
  }
  applyDeclaredEffects(
    ctx,
    unit,
    skill,
    skill.preparation && !isStanding(unit) ? [] : skill.effects,
    targets,
    targetIds,
    env,
  );
  if (!ctx.currentAction.failed && skill.successEffects?.length) {
    applyDeclaredEffects(
      ctx,
      unit,
      skill,
      skill.successEffects,
      targets,
      targetIds,
      env,
    );
  }
  if (!ctx.currentAction.failed && isStanding(unit) && (skill.successCostHp !== undefined || skill.successCostMp !== undefined)) {
    const costEnv = { ...env, source: unit };
    const hp = Math.min(Math.max(0, unit.attrs.hp - MIN_HP), Math.max(0, Math.floor(evalExpr(skill.successCostHp, costEnv))));
    const mp = Math.min(unit.attrs.mp, Math.max(0, Math.floor(evalExpr(skill.successCostMp, costEnv))));
    if (hp > 0) {
      unit.attrs.hp -= hp;
      recordHpLoss(ctx, unit, hp);
      ctx.emit({ type: EventType.HpCost, unitId: unit.id, amount: hp, hpAfter: unit.attrs.hp });
    }
    if (mp > 0) {
      unit.attrs.mp -= mp;
      ctx.emit({ type: EventType.MpCost, unitId: unit.id, amount: mp, mpAfter: unit.attrs.mp });
    }
  }
  if (!ctx.currentAction.failed && skill.resolutionEffects?.length) {
    ctx.currentAction.beforeSpellRepeat = {
      effectiveHits: { ...ctx.currentAction.effectiveSpellHits },
      impactDamage: { ...ctx.currentAction.impactDamageByTarget },
      defeatedIds: [...(ctx.currentAction.killedTargetIds ?? [])],
      resourceBalances: Object.fromEntries(unit.resources.map(resource => [resource.id, resource.current])),
    };
  }
  // Repeat only a direct damaging spell; do not repeat utility effects or costs.
  if (!ctx.currentAction.failed && isStanding(unit) && !ctx.state.result &&
      skill.tags.includes(SkillTag.Spell) &&
      !commandBlockReason(ctx, unit, actionCommand) && skill.effects.length > 0 &&
      skill.effects.every(effect => effect.type === EffectType.SpellHit && !effect.targeting)) {
    for (const passiveId of unit.passives) {
      const passive = skillOf(ctx.skills, unit, passiveId);
      const repeat = passive?.innate?.spellRepeat;
      if (!repeat) continue;
      if (targets.some(isStanding) && ctx.rng.chance(repeat.chance)) {
        ctx.emit({ type: EventType.MechanicTriggered, mechanicId: passiveId, name: passive!.name, sourceId: unit.id, targetId: targets[0]?.id });
        ctx.currentAction.spellRepeatFactor = repeat.factor;
        applyDeclaredEffects(ctx, unit, skill, skill.effects, targets, targetIds, env);
        ctx.currentAction.spellRepeatFactor = undefined;
      }
      break;
    }
  }
  if (!ctx.currentAction.failed && isStanding(unit) && skill.resolutionEffects?.length)
    applyDeclaredEffects(ctx, unit, skill, skill.resolutionEffects, targets, targetIds, env, true);
  const kind = skill.tags.includes(SkillTag.Physical)
    ? DamageKind.Physical
    : skill.tags.includes(SkillTag.Spell)
      ? DamageKind.Spell
      : undefined;
  if (!ctx.currentAction.failed) {
    const modifiers = combatModifiers(ctx, unit, { skill, skillId: skill.id, target: targets[0], kind });
    if (skill.cooldownRounds && !(ctx.currentAction.killedTargetIds?.length && modifiers.some(m => m.resetCooldownOnKill))) {
      (unit.cooldowns ??= {})[skill.id] = ctx.state.round + skill.cooldownRounds;
    }
    const skipChance = modifierValue(modifiers, 'recoverySkipChance', unit, targets[0], skill);
    if (skill.recoveryStatusId && skipChance > 0) {
      const chance = Math.min(1, skipChance);
      const success = ctx.rng.chance(chance);
      ctx.emit({ type: EventType.ChanceResolved, branchId: `${skill.id}.recovery`, sourceId: unit.id, chance, success });
      if (success) {
        unit.flags.skipNextAction = false;
        removeStatus(ctx, unit, skill.recoveryStatusId, StatusRemoveReason.Consumed);
      }
    }
  }
  if (!ctx.currentAction.failed) finishPhysicalKillFollowUp(ctx, unit, skill);
  consumeDamagingActionStatuses(ctx, unit);
  if (!ctx.currentAction.failed && skill.tags.includes(SkillTag.Spell) && !invokesAttackSkills(skill))
    unit.spellActionsSinceEntry = (unit.spellActionsSinceEntry ?? 0) + 1;
  ctx.hooks.emit(HookName.AfterAction, {
    source: unit,
    target: targets[0],
    skillId: skill.id,
    kind,
    isPrimary: true,
    hpDamage: ctx.currentAction.primaryHpDamage ?? 0,
    origin: DamageOrigin.ActionDirect,
  });
  consumeDamageFactorStatuses(ctx, unit);
  if (!ctx.currentAction.failed && !ctx.invokingAttackSkills) {
    if (isActiveAttackSkill(skill)) rememberAttack(ctx, unit, kind);
    else clearAttackMemory(unit);
  }
  if (!ctx.currentAction.failed) (unit.skillUses ??= {})[skill.id] = (unit.skillUses?.[skill.id] ?? 0) + 1;
  ctx.currentAction = undefined;
}

/** Update once after all native segments/repeats and attached effects have finished. */
function rememberAttack(ctx: BattleContext, unit: Unit, kind?: DamageKind): void {
  const action = ctx.currentAction;
  if (!action || ctx.invokingAttackSkills) return;
  const history = (unit.actionHistory ??= {});
  history.lastAttackTargetId = action.primaryTargetId;
  history.lastAttackKind = kind;
  for (const target of ctx.state.units) {
    if (!action.incomingAttackTargetIds?.includes(target.id)) continue;
    (target.actionHistory ??= {}).lastIncomingAttack = { sourceId: unit.id, skillId: action.skillId };
  }
}

function clearAttackMemory(unit: Unit): void {
  if (!unit.actionHistory) return;
  delete unit.actionHistory.lastAttackTargetId;
  delete unit.actionHistory.lastAttackKind;
}

function applyDeclaredEffects(
  ctx: BattleContext,
  unit: Unit,
  skill: SkillDef,
  effects: SkillDef['effects'],
  targets: Unit[],
  targetIds: string[],
  env: ReturnType<typeof makeEnv>,
  settling = false,
): void {
  for (const effect of effects) {
    // 战斗已结束后不再产生伤害/状态，但仍结清本次技能声明的事实与资源变化。
    if (
      ctx.state.result &&
      !(settling && (effect.type === EffectType.ApplyStatus || effect.type === EffectType.ModifyStatusDuration) && effect.self) &&
      !(settling && effect.type === EffectType.RandomBranch && effect.failureEffects.length === 0 &&
        effect.successEffects.every(child => child.type === EffectType.ModifyStatusDuration && child.self)) &&
      !(effect.type === EffectType.ApplyStatus && effect.allowDowned) &&
      !new Set<string>([
        EffectType.ModifyResource,
        EffectType.ModifyResourceQueue,
        EffectType.ModifyFact,
        EffectType.Heal,
        EffectType.RestoreHp,
        EffectType.RestoreMp,
        EffectType.RemoveWound,
        EffectType.ApplyBarrier,
        EffectType.EmitMechanic,
      ]).has(effect.type)
    )
      continue;
    const healingGroup = effect.type === EffectType.Heal && effect.targeting?.recoveryTarget === 'injured';
    const resolvedTargets = effect.targeting
      ? resolveSkillTargets(
          ctx,
          unit,
          { ...skill, targeting: effect.targeting, effects: [effect] },
          targetIds,
          undefined,
          undefined,
          healingGroup ? { ...env, state: ctx.state } : undefined,
        )
      : targets;
    const effectTargets = effect.when
      ? resolvedTargets.filter((target) =>
          matchesWhen(ctx, effect.when, {
            source: unit,
            target,
            skill,
            skillId: skill.id,
            markKey: `${skill.id}:effect`,
          }),
        )
      : resolvedTargets;
    if ((resolvedTargets.length > 0 || healingGroup) && effectTargets.length === 0) {
      continue;
    }
    if (effect.targeting && !healingGroup) {
      for (const target of effectTargets) {
        applyEffect(ctx, unit, skill, effect, [target], {
          ...makeEnv(unit, skill, effectTargets),
          target,
          targetStatusStacks: targetStatusStacks(ctx, effect.when, target),
        });
      }
    } else {
      const target = effectTargets[0] ?? env.target;
      applyEffect(ctx, unit, skill, effect, effectTargets, {
        ...env,
        target,
        targets: healingGroup ? effectTargets.length : env.targets,
        targetStatusStacks: targetStatusStacks(ctx, effect.when, target),
      });
    }
    env.damage = ctx.lastStrikeDamage;
    const envTarget = effectTargets[0] ?? env.target;
    env.impactDamage = envTarget
      ? (ctx.currentAction?.impactDamageByTarget[envTarget.id] ?? 0)
      : 0;
    consumeWhen(ctx, effect.when, {
      source: unit,
      target: effectTargets[0],
      skill,
      skillId: skill.id,
      markKey: `${skill.id}:effect`,
    });
  }
}

/** 蓝不足、横扫气血未过半等：技能失败后改打普攻（端游常见兜底）。 */
function fallbackToAttack(
  ctx: BattleContext,
  unit: Unit,
  targetIds: string[],
  reason: string,
): void {
  ctx.emit({ type: EventType.ActionFailed, unitId: unit.id, reason });
  if (commandBlockReason(ctx, unit, { type: CommandType.Attack, target: targetIds[0] ?? "" })) return;
  const policy = commandPolicyOf(ctx, unit).policy;
  if (policy === CommandPolicy.RandomAttackTarget || policy === CommandPolicy.RandomNormalAttackTarget) {
    const command = unit.command;
    const target =
      policy === CommandPolicy.RandomAttackTarget && command?.type === CommandType.Skill &&
      skillOf(ctx.skills, unit, command.skillId)?.tags.includes(
        SkillTag.Physical,
      )
        ? ctx.state.units.find(
            (candidate) => candidate.id === (targetIds[0] ?? unit.lastTargetId),
          )
        : pickRandomAttackTarget(ctx, unit);
    if (target && target.id !== unit.id && isStanding(target))
      resolvePhysicalAttack(ctx, unit, target.id, true);
    return;
  }
  const fallback = resolveAliveTarget(
    ctx,
    unit,
    targetIds[0] ?? unit.lastTargetId,
  );
  if (fallback) resolvePhysicalAttack(ctx, unit, fallback.id);
}

/** Keep physical/spell reduction for the entire action; fixed damage cannot consume it. */
function consumeDamagingActionStatuses(ctx: BattleContext, unit: Unit): void {
  if (!ctx.currentAction?.hasPhysicalOrSpellImpact) return;
  for (const id of ctx.currentAction.initialSourceStatusIds ?? [])
    if (ctx.statusDefs.get(id)?.consumeAfterDamagingAction) removeStatus(ctx, unit, id, StatusRemoveReason.Consumed);
}

function consumeDamageFactorStatuses(ctx: BattleContext, unit: Unit): void {
  for (const status of ctx.currentAction?.damageFactorStatusesUsed ?? []) {
    if (unit.statuses.includes(status)) removeStatus(ctx, unit, status.id, StatusRemoveReason.Consumed, status.sourceId);
  }
}
