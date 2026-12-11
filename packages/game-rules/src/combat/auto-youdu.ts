import { statusesOf } from '@daoyou/combat-core/units';
import { effectiveAttrs, isStanding, skillOf, statusCandidates } from '@daoyou/combat-core';
import { CommandType, SkillTag, UnitKind } from '@daoyou/combat-core/enums';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import type { BattleState, CombatV6CommandOptions, Command, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { YOUDU_PATH_ID as Path, YOUDU_SKILL_ID as Skill } from '@daoyou/game-content/sects/youdu';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';

export function youduDefaultPolicy(unit: Unit, strategy: AutoStrategy | undefined) {
  if (unit.kind !== UnitKind.Player || !unit.tags.includes('sect.youdu') || !strategy) return;
  const normalized = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(Path).find(pathId => JSON.stringify(defaultAutoStrategy(pathId)) === normalized);
}

const hpRatio = (unit: Unit) => unit.attrs.hp / Math.max(1, unit.attrs.maxHp);
const lowHpFirst = (a: Unit, b: Unit) => hpRatio(a) - hpRatio(b) || a.slot - b.slot;
const hasStatus = (unit: Unit, kind: string) => statusesOf(unit).some(status => status.kind === kind);
type YouduCommand = Extract<Command, { type: 'skill' | 'attack' | 'defend' }>;

export function chooseYouduDefault(
  state: BattleState, source: Unit, policy: string, options: CombatV6CommandOptions,
  skills: ReadonlyMap<string, SkillDef>, statuses: ReadonlyMap<string, StatusDef>,
): YouduCommand {
  if (policy !== Path.SoulJudge && policy !== Path.PoisonMaster) return { type: CommandType.Defend };
  const standing = state.units.filter(isStanding);
  const players = standing.filter(unit => unit.kind === UnitKind.Player && unit.side === source.side);
  // PvP exposes a health bar, while PvE targets expose current HP.
  const pvp = state.units.some(unit => unit.kind === UnitKind.Player && unit.side !== source.side);
  const highestHp = (a: Unit, b: Unit) =>
    (pvp ? hpRatio(b) - hpRatio(a) : b.attrs.hp - a.attrs.hp) || a.slot - b.slot;
  const targetsFor = (id: string) => {
    const option = options.skills.find(skill => skill.skillId === id && skill.canExecuteNow);
    return option ? standing.filter(unit => option.selectableTargetIds.includes(unit.id)) : [];
  };
  const cast = (skillId: string, target: Unit): YouduCommand => ({ type: CommandType.Skill, skillId, targets: [target.id] });
  const witherTargets = targetsFor(Skill.Wither).sort(highestHp);
  if (witherTargets[0] && players.some(unit => hpRatio(unit) < 0.45)) return cast(Skill.Wither, witherTargets[0]);
  if (policy === Path.SoulJudge) {
    const seal = targetsFor(Skill.SoulSeal).filter(unit => unit.kind === UnitKind.Player && hpRatio(unit) < 0.40 &&
      hasStatus(unit, 'youdu.poison') && !statusesOf(unit).some(status => statuses.get(status.id)?.blocksRevive)).sort(lowHpFirst)[0];
    if (seal) return cast(Skill.SoulSeal, seal);
    const definition = skillOf(skills, source, Skill.Dispel);
    const model = definition && skillReadModel(definition);
    const effect = model && model.action.ordered.flatMap(effect =>
      effect.type === 'withTargets' ? model.list(effect.effects).all('changeStatuses') : effect.type === 'changeStatuses' ? [effect] : [],
    ).find(effect => effect.guard === 'group' || effect.guard === 'target');
    const dispel = effect && targetsFor(Skill.Dispel)
      .map(target => ({ target, buffs: statusCandidates({ state, statusDefs: statuses }, target, effect.selection, { source, mode: 'eligible' }) }))
      .filter(({ buffs }) => buffs.length >= 2 || buffs.some(buff => statuses.get(buff.id)?.dispelClass === 'art'))
      .sort((a, b) => b.buffs.length - a.buffs.length || a.target.slot - b.target.slot)[0];
    if (dispel) return cast(Skill.Dispel, dispel.target);
  } else {
    const siphon = targetsFor(Skill.Siphon).filter(unit => !hasStatus(unit, 'youdu.siphon'));
    const physicalAlly = players.some(ally => {
      if (ally.id === source.id) return false;
      if (ally.command?.type === CommandType.Attack) return true;
      if (ally.command?.type === CommandType.Skill) {
        return skillOf(skills, ally, ally.command.skillId)?.tags.includes(SkillTag.Physical) ?? false;
      }
      if (ally.command) return false;
      const attrs = effectiveAttrs(ally);
      return attrs.physicalAtk > attrs.magicAtk;
    });
    if (siphon.length >= 2 && physicalAlly) return cast(Skill.Siphon, siphon[0]);
    const fresh = witherTargets.find(unit => !hasStatus(unit, 'youdu.poison'));
    if (fresh && players.some(unit => hpRatio(unit) < 0.70)) return cast(Skill.Wither, fresh);
  }
  const edict = targetsFor(Skill.Edict).sort(lowHpFirst)[0];
  if (edict) return cast(Skill.Edict, edict);
  const enemy = standing.filter(unit => options.attackTargetIds.includes(unit.id)).sort(lowHpFirst)[0];
  return enemy ? { type: CommandType.Attack, target: enemy.id } : { type: CommandType.Defend };
}
