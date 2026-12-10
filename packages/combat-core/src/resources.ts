import type { BattleContext } from './context.js';
import { EventType } from './enums.js';
import { evalExpr } from './expr.js';
import { passiveSkills } from './skills.js';
import type { CombatResourceState, ExprEnv, SkillEffect, Unit } from './types.js';
import { resourceOf } from './units.js';

/** Commit one bounded balance and return the result before responding to it. */
export function writeResource(
  ctx: BattleContext, source: Unit, owner: Unit, resource: CombatResourceState, requested: number,
) {
  const before = resource.current;
  const max = resource.max ?? Number.MAX_SAFE_INTEGER;
  const after = Math.max(0, Math.min(max, requested));
  resource.current = after;
  if (before !== after) ctx.emit({
    type: EventType.ResourceChanged, sourceId: source.id, unitId: owner.id, resourceId: resource.id, before, after,
  });
  return { before, after, overflow: Math.max(0, requested - max), reachedMax: resource.max !== null && before < max && after === max };
}

export function resourceQueue(skills: BattleContext['skills'], owner: Unit, id: string) {
  const definition = passiveSkills(skills, owner).flatMap(skill => skill.resourceQueues ?? []).find(queue => queue.id === id);
  if (!definition) return;
  const resources = definition.resourceIds.map(resourceId => resourceOf(owner, resourceId));
  if (resources.some(resource => !resource)) return;
  const members = resources as CombatResourceState[];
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
    if (chance <= 0) return;
    const success = ctx.rng.chance(chance);
    ctx.emit({ type: EventType.ChanceResolved, branchId: effect.chance.branchId, sourceId: owner.id, targetId: undefined, chance, success });
    if (!success) return;
  }
  const ejected = effect.operation === 'append' && items.length >= capacity ? items.shift() : undefined;
  if (effect.operation === 'append') items.push(effect.resourceId);
  if (effect.operation === 'dropOldest') items.shift();
  const next = (effect.operation === 'consumeColor' ? items.filter(id => id !== effect.resourceId) : items).slice(0, capacity);
  for (const member of members) {
    const positions = next.flatMap((id, index) => id === member.id ? [index] : []);
    member.max = capacity;
    member.positions = positions;
    writeResource(ctx, owner, owner, member, positions.length);
  }
  return definition.onEject?.find(reaction => reaction.resourceId === ejected);
}
