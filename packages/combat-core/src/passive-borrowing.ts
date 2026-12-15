import type { BattleContext } from './context.js';
import { EventType } from './enums.js';
import { resolveChance } from './chance.js';
import { clearMemory, readMemory } from './memory.js';
import { evalExpr } from './expr.js';
import { borrowedPassiveIds, skillOf, passiveIds, passiveSkills } from './skills.js';
import type { ExprEnv, SkillEffect, Unit } from './types.js';

export function borrowPassives(ctx: BattleContext, owner: Unit, donor: Unit,
  effect: Extract<SkillEffect, { type: 'borrowPassives' }>, env: ExprEnv): void {
  const pool = skillOf(ctx.skills, owner, effect.poolSkillId)?.passiveBorrowing;
  if (!pool || (effect.mode === 'one' && borrowedPassiveIds(owner, pool).length >= pool.maxCount)) return;
  const available = new Set(passiveSkills(ctx.skills, donor).map(skill => skill.id));
  const known = new Set(passiveIds(owner));
  const candidates = pool.candidates.filter(({ skillId, equivalents = [] }) =>
    (available.has(skillId) || equivalents.some(id => available.has(id))) &&
    !known.has(skillId) && !equivalents.some(id => known.has(id)));
  if (!candidates.length) return;

  const chance = evalExpr(effect.chance, { ...env, target: donor });
  const roll = (branchId: string) => resolveChance(ctx, branchId, owner, chance, donor);
  const selected = effect.mode === 'each'
    ? candidates.filter(candidate => roll(effect.branchId + '.' + candidate.skillId))
    : roll(effect.branchId) ? [candidates[Math.floor(ctx.rng.next() * candidates.length)]] : [];
  if (!selected.length && effect.guaranteeOne) {
    selected.push(candidates[Math.floor(ctx.rng.next() * candidates.length)]);
  }
  while (selected.length > pool.maxCount) selected.splice(Math.floor(ctx.rng.next() * selected.length), 1);
  for (const { skillId } of selected) {
    const skill = skillOf(ctx.skills, owner, skillId);
    if (!skill) continue;
    (owner.passiveGrants ??= []).push({ skillId, poolKey: pool.factKey, donorId: donor.id });
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: skillId,
      name: pool.eventNames.grantPrefix + skill.name, sourceId: owner.id, targetId: donor.id });
  }
}

export function releaseBorrowedPassives(ctx: BattleContext, owner: Unit,
  effect: Extract<SkillEffect, { type: 'releaseBorrowedPassives' }>): void {
  const pool = skillOf(ctx.skills, owner, effect.poolSkillId)?.passiveBorrowing;
  if (!pool) return;
  const known = borrowedPassiveIds(owner, pool);
  if (!known.length) return;
  const selected = effect.mode === 'randomOne' ? [known[Math.floor(ctx.rng.next() * known.length)]] : known;
  const remaining = owner.passiveGrants!.filter(grant => grant.poolKey !== pool.factKey || !selected.includes(grant.skillId));
  if (remaining.length) owner.passiveGrants = remaining;
  else delete owner.passiveGrants;
  for (const id of selected) {
    ctx.emit({ type: EventType.MechanicTriggered, mechanicId: id,
      name: pool.eventNames.releasePrefix + (skillOf(ctx.skills, owner, id)?.name ?? id), sourceId: owner.id });
  }
}

/** Older snapshots stored the grant both in passives and in a source-keyed memory slot. */
export function restorePassiveGrants(unit: Unit, skills: BattleContext['skills']): void {
  if (unit.passiveGrants || !unit.memory?.fromSource) return;
  const pools = [...skills.keys()].flatMap(id => {
    const pool = skillOf(skills, unit, id)?.passiveBorrowing;
    return pool ? [pool] : [];
  });
  const grants = unit.passives.flatMap(skillId => {
    const pool = pools.find(candidate => candidate.candidates.some(entry => entry.skillId === skillId) &&
      readMemory(unit, candidate.factKey, skillId));
    return pool ? [{ skillId, poolKey: pool.factKey }] : [];
  });
  if (!grants.length) return;
  unit.passiveGrants = grants;
  const granted = new Set(grants.map(grant => grant.skillId));
  unit.passives = unit.passives.filter(id => !granted.has(id));
  for (const grant of grants) clearMemory(unit, grant.poolKey, grant.skillId);
}
