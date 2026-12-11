import type { BattleContext } from './context.js';
import { resolveChance } from './chance.js';
import { MIN_HP } from './constants.js';
import { EventType } from './enums.js';
import { evalExpr } from './expr.js';
import { recordHpLoss } from './hp-loss.js';
import { passiveSkills } from './skills.js';
import type { ExprEnv, SkillEffect, Unit, UnitResource } from './types.js';
import { isStanding, resourceBalance, resourceOf } from './units.js';

type ResourceChange =
  | { kind: 'scalar'; resource: Extract<UnitResource, { current: number }>; amount: number; operation: 'set' | 'add' | 'pay' }
  | { kind: 'hp'; amount: number; operation: 'pay' }
  | { kind: 'mp'; amount: number; operation: 'restore' | 'drain' | 'pay'; allowDowned?: boolean; absorption?: { statusId?: string } };

/** Apply one balance change, retaining the payment, drain and recovery event identities. */
export function changeResource(ctx: BattleContext, source: Unit, owner: Unit, change: ResourceChange) {
  const { kind, operation, amount } = change;
  if (kind === 'scalar') {
    const resource = change.resource;
    const before = resource.current;
    const requested = operation === 'set' ? amount : before + (operation === 'pay' ? -amount : amount);
    const max = resource.max ?? Number.MAX_SAFE_INTEGER;
    const after = operation === 'pay' ? requested : Math.max(0, Math.min(max, requested));
    resource.current = after;
    reportResourceChange(ctx, source, owner, resource.id, before, after);
    return { before, after, overflow: Math.max(0, requested - max), reachedMax: resource.max !== null && before < max && after === max };
  }

  const before = owner.attrs[kind];
  const result = { before, after: before, overflow: 0, reachedMax: false };
  if (operation === 'drain' && !change.allowDowned && !isStanding(owner)) return result;
  const magnitude = Math.max(0, Math.floor(amount));
  const mpBeforeMax = owner.attrs.maxMp;
  const after = result.after = kind === 'hp' ? before - Math.min(Math.max(0, before - MIN_HP), magnitude)
    : operation === 'restore' ? Math.min(mpBeforeMax, before + magnitude)
    : operation === 'drain' ? before - Math.max(0, Math.min(before, magnitude))
    : before - Math.max(0, amount); // A cost has already been quoted and approved.
  owner.attrs[kind] = after;
  const spent = before - after;
  if (kind === 'hp' && spent > 0) {
    recordHpLoss(ctx, owner, spent);
    ctx.emit({ type: EventType.HpCost, unitId: owner.id, amount: spent, hpAfter: after });
  } else if (kind === 'mp') {
    if (operation === 'restore') {
      result.overflow = Math.max(0, before + magnitude - mpBeforeMax);
      result.reachedMax = before < mpBeforeMax && after === mpBeforeMax;
      if (spent < 0) ctx.emit({ type: EventType.MpRestore, unitId: owner.id, amount: -spent, mpAfter: after });
    } else if (spent > 0) {
      if (operation === 'drain') ctx.emit({ type: EventType.MpDamage, sourceId: source.id, targetId: owner.id, amount: spent, mpAfter: after });
      else ctx.emit({ type: EventType.MpCost, unitId: owner.id, amount, mpAfter: after,
        ...(change.absorption && { absorbedDamage: amount, statusId: change.absorption.statusId }) });
    }
  }
  return result;
}

function reportResourceChange(ctx: BattleContext, source: Unit, owner: Unit, resourceId: string, before: number, after: number): void {
  if (before !== after) ctx.emit({
    type: EventType.ResourceChanged, sourceId: source.id, unitId: owner.id, resourceId, before, after,
  });
}

export function resourceQueue(skills: BattleContext['skills'], owner: Unit, id: string) {
  const definition = passiveSkills(skills, owner).flatMap(skill => skill.resourceQueues ?? []).find(queue => queue.id === id);
  if (!definition) return;
  const members = definition.resourceIds.map(resourceId => resourceOf(owner, resourceId));
  if (!members.every(member => member !== undefined)) return;
  const items = members.flatMap(resource => (resource.positions ?? []).map(position => ({ position, id: resource.id })))
    .sort((a, b) => a.position - b.position).map(item => item.id);
  return { definition, members, items };
}

export function queueCapacity(queue: NonNullable<ReturnType<typeof resourceQueue>>, env: ExprEnv): number {
  return Math.max(0, Math.min(16, Math.floor(evalExpr(queue.definition.capacity, env))));
}

export function updateResourceQueue(ctx: BattleContext, owner: Unit,
  effect: Extract<SkillEffect, { type: 'modifyResourceQueue' }>, env: ExprEnv,
) {
  const queue = resourceQueue(ctx.skills, owner, effect.queueId);
  if (!queue) return;
  const { definition, members, items } = queue;
  const capacity = queueCapacity(queue, env);
  if (effect.operation === 'append' && (!definition.resourceIds.includes(effect.resourceId) || capacity === 0 ||
    (items.length >= capacity && effect.overflow !== 'ejectOldest'))) return;
  if (effect.operation === 'dropOldest' && !items.length) return;
  if (effect.chance) {
    const chance = Math.min(1, evalExpr(effect.chance.rate, env));
    if (chance <= 0 || !resolveChance(ctx, effect.chance.branchId, owner, chance)) return;
  }
  const ejected = effect.operation === 'append' && items.length >= capacity ? items.shift() : undefined;
  if (effect.operation === 'append') items.push(effect.resourceId);
  if (effect.operation === 'dropOldest') items.shift();
  const next = (effect.operation === 'consumeColor' ? items.filter(id => id !== effect.resourceId) : items).slice(0, capacity);
  for (const member of members) {
    const positions = next.flatMap((id, index) => id === member.id ? [index] : []);
    const index = owner.resources.indexOf(member);
    owner.resources[index] = { id: member.id, name: member.name, max: capacity, positions };
    reportResourceChange(ctx, owner, owner, member.id, resourceBalance(member), positions.length);
  }
  return definition.onEject?.find(reaction => reaction.resourceId === ejected);
}
