/**
 * 将自动复用和超时补令转换为具体指令。封印在行动生效时裁定。
 * 独立捕捉通过带 capture 配置的技能执行，原始 catch 和 item 指令未实现。
 */
import type { BattleContext } from "./context.js"
import { CommandType } from "./enums.js"
import { commandBlockReason } from "./status.js"
import { enemiesOf, firstEnemy } from './unit-query.js';
import type { Command, Unit } from "./types.js"

import { isResting } from './units.js';
import { commandSkill } from './skills.js';
import { quoteSkillPayment } from './requirements.js';

const UNSUPPORTED = new Set<Command["type"]>([CommandType.Item, CommandType.Catch])

export function isUnsupported(command: Command): boolean {
  return UNSUPPORTED.has(command.type)
}

export function materializeCommand(ctx: BattleContext, unit: Unit, command: Command): Command {
  if (command.type === CommandType.Auto) {
    unit.flags.auto = true
    if (isResting(unit)) return { type: CommandType.Defend }
    if (unit.lastCommand && unit.lastCommand.type !== CommandType.Auto) {
      return preselectCommand(ctx, unit, unit.lastCommand)
    }
    return defaultAttack(ctx, unit)
  }
  if (command.type === CommandType.Attack && !command.target) {
    return attackWithDefaultTarget(ctx, unit)
  }
  return command
}

/** 优先打上回合目标，否则按敌方站位取第一个存活者。 */
function attackWithDefaultTarget(ctx: BattleContext, unit: Unit): Command {
  const last = unit.lastTargetId
  const still = last ? enemiesOf(ctx.state, unit).find((e) => e.id === last) : undefined
  const target = still ?? firstEnemy(ctx.state, unit)
  if (!target) return { type: CommandType.Defend }
  return { type: CommandType.Attack, target: target.id }
}

function defaultAttack(ctx: BattleContext, unit: Unit): Command {
  const attack = attackWithDefaultTarget(ctx, unit)
  return commandBlockReason(ctx, unit, attack, 'preselect') ? { type: CommandType.Defend } : attack
}

/** Frozen choices keep their command and targets across a seal; independent self restrictions still apply. */
function preselectCommand(ctx: BattleContext, unit: Unit, command: Command): Command {
  return commandBlockReason(ctx, unit, command, 'preselect')
    ? defaultAttack(ctx, unit)
    : materializeCommand(ctx, unit, command)
}

export function fillMissingCommand(ctx: BattleContext, unit: Unit): Command {
  if (isResting(unit)) return { type: CommandType.Defend }
  if (unit.flags.auto && unit.lastCommand && unit.lastCommand.type !== CommandType.Auto) {
    return preselectCommand(ctx, unit, unit.lastCommand)
  }
  const chosen = ctx.rules.decideCommand({
    unit,
    state: ctx.state,
    enemies: enemiesOf(ctx.state, unit),
    allies: ctx.state.units.filter((u) => u.side === unit.side && u.id !== unit.id),
  })
  return preselectCommand(ctx, unit, chosen)
}

export function rememberCommand(ctx: BattleContext, unit: Unit, command: Command): void {
  const skill = command.type === CommandType.Skill ? commandSkill(ctx.skills, unit, command.skillId) : undefined
  const payment = skill && quoteSkillPayment(ctx, unit, skill)
  unit.lockedSkillPayment = payment && skill ? { skillId: skill.id, payment } : undefined
  unit.command = command
  if (command.type !== CommandType.Auto && !command.reselectPolicy) unit.lastCommand = command
  if (command.type === CommandType.Attack) unit.lastTargetId = command.target
  if (command.type === CommandType.Skill && command.targets[0]) unit.lastTargetId = command.targets[0]
  if (command.type === CommandType.Protect) unit.lastTargetId = command.target
}
