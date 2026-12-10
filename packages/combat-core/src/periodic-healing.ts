import type { BattleContext } from './context.js';
import { applyHeal } from './damage.js';
import { DamageOrigin, HookName, StatusRemoveReason } from './enums.js';
import { evalExpr } from './expr.js';
import { removeStatus } from './status-removal.js';
import { compareLowestHp, injuredAllyTargets } from './targeting.js';
import type { ExprEnv, StatusDef, StatusInstance, Unit } from './types.js';
import { isStanding, recoverableHp } from './units.js';

export function snapshotPeriodicHeal(ctx: BattleContext, def: StatusDef, source: Unit, env: ExprEnv): StatusInstance['periodicHeal'] {
  const rule = def.periodicHeal;
  if (!rule) return;
  const healing = {
    power: evalExpr(rule.power, env),
    immediate: Boolean(evalExpr(rule.immediateWhen, env)),
    redirectOnFull: Boolean(evalExpr(rule.redirectOnFullWhen, env)),
  };
  // Reserve the whole group even if one recipient rejects or later loses the status.
  if (healing.redirectOnFull && env.target)
    rememberPeriodicHealGroup(source, def.kind, ctx.state.round, env.targetGroupIds ?? [env.target.id]);
  return healing;
}

export function rememberPeriodicHealGroup(source: Unit, kind: string, appliedRound: number, recipients: readonly string[]) {
  const groups = source.periodicHealGroups ??= [];
  const existing = groups.find(group => group.kind === kind && group.appliedRound === appliedRound);
  if (existing) existing.recipients = [...new Set([...existing.recipients, ...recipients])];
  else groups.push({ kind, appliedRound, recipients: [...recipients] });
}

export function healFromStatus(ctx: BattleContext, def: StatusDef, source: Unit, target: Unit, power: number) {
  applyHeal(ctx, source, target, power, false, false, false, def.periodicHeal?.origin ?? DamageOrigin.Status);
}

const groupKey = (sourceId: string, kind: string, appliedRound: number) => JSON.stringify([sourceId, kind, appliedRound]);

export function bindPeriodicHealing(ctx: BattleContext): void {
  ctx.hooks.on(HookName.OnRoundEnd, () => {
    if (ctx.state.result) return;
    const { round, units } = ctx.state;
    const scheduled = units.filter(isStanding).flatMap(owner => owner.statuses.flatMap(status => {
      const healing = status.periodicHeal;
      return healing ? [{ owner, status, healing }] : [];
    }));
    const used = new Map<string, Set<Unit>>();
    for (const { owner, status, healing } of scheduled) {
      const source = units.find(unit => unit.id === status.sourceId);
      const def = ctx.statusDefs.get(status.id);
      const rule = def?.periodicHeal;
      if (!rule) continue;
      if (source && (status.appliedRound !== round || !healing.immediate)) {
        const key = groupKey(source.id, status.kind, status.appliedRound);
        const recipients = used.get(key) ?? new Set<Unit>();
        let target: Unit | undefined = owner;
        if (healing.redirectOnFull && status.appliedRound < round && owner.attrs.hp >= recoverableHp(owner)) {
          const original = source.periodicHealGroups?.find(group => group.kind === status.kind && group.appliedRound === status.appliedRound);
          target = injuredAllyTargets(source, units, ctx.skills, ctx.statusDefs)
            .filter(ally => !recipients.has(ally) && !original?.recipients.includes(ally.id))
            .sort((a, b) => compareLowestHp(a, b, rule.preferGreaterHpDeficit))[0];
        }
        if (target) {
          recipients.add(target);
          used.set(key, recipients);
          healFromStatus(ctx, def, source, target, healing.power);
        }
      }
      if (!def.untilBattleEnd && status.remainingRounds <= 1 && owner.statuses.includes(status))
        removeStatus(ctx, owner, status.id, StatusRemoveReason.Expired, status.sourceId);
    }
    const activeGroups = new Set(units.flatMap(unit => unit.statuses.flatMap(status => status.periodicHeal?.redirectOnFull
      ? [groupKey(status.sourceId, status.kind, status.appliedRound)] : [])));
    for (const unit of units) {
      if (!unit.periodicHealGroups) continue;
      unit.periodicHealGroups = unit.periodicHealGroups.filter(group => activeGroups.has(groupKey(unit.id, group.kind, group.appliedRound)));
      if (!unit.periodicHealGroups.length) delete unit.periodicHealGroups;
    }
  }, 20);
}
