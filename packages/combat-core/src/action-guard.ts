import { statusesOf } from './effect-instances.js';
import { effectOrigin, type BattleContext } from './context.js';
import { DamageKind, DamageOrigin, EventType, HookName } from './enums.js';
import type { SkillId, Unit } from './types.js';
import { isStanding } from './units.js';

/** The first damage segment of this root command is intercepted. Later segments still connect. */
export function interceptHostileAction(
  ctx: BattleContext,
  source: Unit,
  target: Unit,
  skillId?: SkillId,
  origin: DamageOrigin = DamageOrigin.ActionDirect,
  kind?: DamageKind,
  seal = false,
): boolean {
  if (source.side === target.side || !isStanding(target) ||
      origin !== DamageOrigin.ActionDirect || effectOrigin(ctx) !== DamageOrigin.ActionDirect ||
      ctx.currentAction?.sourceId !== source.id) return false;
  if (ctx.commandScope && ctx.commandScope.sourceId !== source.id) return false;
  const intercepted = ctx.commandScope?.interceptedTargetIds ?? (ctx.currentAction.standaloneInterceptions ??= new Set());
  if (intercepted.has(target.id)) {
    const selective = statusesOf(target).some(instance => ctx.statusDefs.get(instance.id)?.interceptDamageAndSealsOnly);
    return !selective || kind === undefined;
  }
  if (target.flags.hostileActionGuardRound === ctx.state.round) return false;
  const status = statusesOf(target).find(instance => {
    const def = ctx.statusDefs.get(instance.id);
    return def?.interceptHostileAction && (!def.interceptDamageAndSealsOnly ||
      kind === DamageKind.Physical || kind === DamageKind.Spell || seal);
  });
  if (!status) return false;
  intercepted.add(target.id);
  target.flags.hostileActionGuardRound = ctx.state.round;
  const def = ctx.statusDefs.get(status.id)!;
  ctx.emit({ type: EventType.MechanicTriggered, mechanicId: status.id, name: def.name,
    sourceId: target.id, targetId: source.id });
  ctx.hooks.emit(HookName.OnHostileActionIntercepted, {
    source, target, skillId, statusId: status.id, statusKind: status.kind, origin,
  });
  return true;
}
