import { isStanding } from '@daoyou/combat-core';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import type { BattleState, CombatV6CommandOptions, Command, StatusDef, Unit } from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';
import { physicalBase } from './daoyou/formulas.js';

const damage = 'guanghan.path.haoyue';
const control = 'guanghan.path.yanshuang';
export const isGuanghanPolicy = (id: string) => id === damage || id === control;

export function guanghanDefaultPolicy(unit: Unit, strategy?: AutoStrategy) {
  if (!strategy || unit.kind !== 'player' || !unit.tags.includes('sect.guanghan')) return;
  const saved = JSON.stringify(AutoStrategySchema.parse(strategy));
  return [damage, control].find(id => JSON.stringify(defaultAutoStrategy(id)) === saved);
}

type Choice = Extract<Command, { type: 'skill' | 'attack' | 'defend' }>;
const has = (unit: Unit, key: string) => statusesOf(unit).some(s => s.id === 'guanghan.status.' + key);
export const iceBarrierByKind = new Map([
  ['guanghan.status.ice', 'guanghan.barrier.ice'],
  ['wuxiang.ice', 'wuxiang.barrier.ice'],
]);
export const iceKinds = [...iceBarrierByKind.keys()];
const frozen = (unit: Unit) => statusesOf(unit).find(s => iceBarrierByKind.has(s.kind));

export function chooseGuanghanDefault(
  state: BattleState, actor: Unit, path: string, options: CombatV6CommandOptions,
  definitions: readonly StatusDef[], pending?: ReadonlySet<string>,
): Choice {
  const { units } = observeAutoBattle(state, actor.id, definitions);
  const source = units.find(unit => unit.id === actor.id)!;
  const available = (key: string) => options.skills.find(s => s.skillId === 'guanghan.skill.' + key && s.canExecuteNow);
  const cast = (key: string, enemy?: Unit): Choice => ({
    type: 'skill', skillId: 'guanghan.skill.' + key, targets: enemy ? [enemy.id] : [],
  });
  const possible = new Set([...options.attackTargetIds, ...options.skills.flatMap(s => s.selectableTargetIds)]);
  const enemies = units.filter(u => u.side !== source.side && isStanding(u) && possible.has(u.id))
    .sort((a, b) => a.attrs.hp - b.attrs.hp || a.slot - b.slot);
  const first = (key: string, pool = enemies) => pool.find(u => available(key)?.selectableTargetIds.includes(u.id));
  const full = has(source, 'full');
  const sweep = first('radiance');
  const ultimate = first('glory');
  const blade = first('blade');
  let attackPool = enemies;
  if (path === control) {
    const free = enemies.filter(u => !frozen(u));
    const canAct = free.filter(u => !statusesOf(u).some(s => definitions.some(d =>
      d.id === s.id && (d.isSeal || d.selfRestriction === 'rest'))))
      .sort((a, b) => Number(pending?.has(b.id) ?? true) - Number(pending?.has(a.id) ?? true) ||
        Number(b.kind === 'player') - Number(a.kind === 'player'));
    // Enemy attack stats are private. Treat an able, unsealed combatant as a potential attacker.
    if (source.attrs.hp < 0.4 * source.attrs.maxHp && !has(source, 'step') && available('step') && canAct.length)
      return cast('step');
    const threat = first('freeze', canAct);
    if (has(source, 'new') && threat) return cast('freeze', threat);
    const level = actor.skillLevels['guanghan.skill.shatter'] ?? 0;
    const forecast = (physicalBase(source.attrs.physicalAtk + 2 * level, 0) + level) *
      (full ? 1.22 : has(source, 'new') ? 0.9 : 1);
    const breakable = enemies.filter(u => {
      const ice = frozen(u);
      return ice && (free.length === 0 || u.attrs.hp <= 3000 || ice.remainingRounds <= 1) &&
        barriersOf(u).reduce((sum, barrier) => sum + barrier.current, 0) <= forecast;
    });
    const shatter = first('shatter', breakable);
    if (shatter) return cast('shatter', shatter);
    // Fill order can bring a frozen target back into a group attack.
    if (free.length === enemies.length) {
      if (full && ultimate && enemies.length >= 5) return cast('glory', ultimate);
      if (sweep && enemies.length >= 3) return cast('radiance', sweep);
    }
    const single = first('blade', free);
    if (single) return cast('blade', single);
    attackPool = free;
  } else {
    // 纯打怪时优先直接铺伤。沧海明月已能扩目标，避免再为绝技休息一轮。
    if (sweep && enemies.length >= 3 && enemies.every(u => u.kind === 'npc')) {
      if (full && ultimate && enemies.length >= 6 && !actor.passives.includes('guanghan.passive.sea'))
        return cast('glory', ultimate);
      return cast('radiance', sweep);
    }
    if (full && ultimate && enemies.length >= 5) return cast('glory', ultimate);
    if (full && sweep && enemies.length >= 3) return cast('radiance', sweep);
    const wine = available('osmanthus');
    if (has(source, 'waxing') && enemies.length >= 4 && !has(source, 'wine') && wine && sweep &&
        source.attrs.mp >= wine.costs.mp + available('radiance')!.costs.mp) return cast('osmanthus');
    if (sweep && enemies.length >= 3 && (enemies.some(u => has(u, 'mark')) || !wine || has(source, 'wine')))
      return cast('radiance', sweep);
    if (blade) return cast('blade', blade);
  }
  const enemy = attackPool.find(u => options.attackTargetIds.includes(u.id));
  return enemy ? { type: 'attack', target: enemy.id } : { type: 'defend' };
}
