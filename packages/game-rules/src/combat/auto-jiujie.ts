import { isStanding, skillOf, statusCandidates } from '@daoyou/combat-core';
import { CommandType, UnitKind } from '@daoyou/combat-core/enums';
import { skillReadModel } from '@daoyou/combat-core/read-model';
import { skillLevelOf } from '@daoyou/combat-core/expr';
import { estimateVisibleResources, visibleOutgoingDamage } from './auto-scoring.js';
import type { BattleState, CombatV6CommandOptions, Command, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { statusesOf } from '@daoyou/combat-core/units';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_PATH_ID as Path, JIUJIE_SKILL_ID as Skill, JIUJIE_STATUS_ID as Status } from '@daoyou/game-content/sects/jiujie';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import { observeAutoBattle } from './auto-observation.js';

export function jiujieDefaultPolicy(unit: Unit, strategy: AutoStrategy | undefined) {
  if (unit.kind !== UnitKind.Player || !unit.tags.includes('sect.jiujie') || !strategy) return;
  const encoded = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(Path).find(id => unit.tags.includes(`sect.${id.replace('.path.', '.')}`) &&
    JSON.stringify(defaultAutoStrategy(id)) === encoded);
}

type DefaultCommand = Extract<Command, { type: 'attack' | 'skill' | 'defend' }>;
const healthRatio = (unit: Unit) => unit.attrs.hp / Math.max(1, unit.attrs.maxHp);

export function chooseJiujieDefault(
  state: BattleState,
  source: Unit,
  path: string,
  options: CombatV6CommandOptions,
  statuses: ReadonlyMap<string, StatusDef>,
  skills: ReadonlyMap<string, SkillDef>,
  pending?: ReadonlySet<string>,
): DefaultCommand {
  const observation = observeAutoBattle(state, source.id, [...statuses.values()]);
  const standing = observation.units.filter(isStanding)
    .sort((a, b) => healthRatio(a) - healthRatio(b) || a.slot - b.slot);
  const eligible = new Map(options.skills.filter(option => option.canExecuteNow)
    .map(option => [option.skillId, new Set(option.selectableTargetIds)]));
  const pool = (id: string) => standing.filter(unit => eligible.get(id)?.has(unit.id));
  const cast = (skillId: string, unit: Unit): DefaultCommand => ({ type: CommandType.Skill, skillId, targets: [unit.id] });

  const clarity = skillOf(skills, source, Skill.ClarityRite);
  const cleanse = clarity && skillReadModel(clarity).action.first('changeStatuses');
  const teammates = standing.filter(u => u.side === source.side && u.kind === UnitKind.Player && u.id !== source.id);
  const ally = cleanse && pool(Skill.ClarityRite).find(unit => {
    const candidates = statusCandidates(
      { state: observation, statusDefs: statuses }, unit, cleanse.selection, { source, mode: 'eligible' },
    );
    if (!teammates.length) return candidates.length > 0;
    // 队伍战中优先抢救行动或濒危队友，避免每回合为普通降防消耗出手。
    return candidates.some(status => {
      const def = statuses.get(status.id);
      if (def?.category === 'control' || def?.isSeal)
        return status.remainingRounds > 1 || !pending || pending.has(unit.id);
      return def?.category === 'dot' && healthRatio(unit) <= 0.25;
    });
  });
  if (ally) return cast(Skill.ClarityRite, ally);

  const enemies = standing.filter(unit => options.attackTargetIds.includes(unit.id));
  if (path === Path.Law && state.round <= 3 && healthRatio(source) >= 0.5 &&
      !statusesOf(source).some(status => status.id === Status.Lightning) &&
      enemies.filter(unit => healthRatio(unit) >= 0.5).length >= 3 &&
      eligible.get(Skill.DrawLightning)?.has(source.id))
    return cast(Skill.DrawLightning, source);

  const rumble = pool(Skill.SkyRumble);
  if (path === Path.Thunder && rumble.length && !source.skillUses?.[Skill.SkyRumble]) {
    // 以己方法力上限折算公开蓝条，估计能否从一招的余量压到不足施法。
    const caster = observation.units.find(u => u.id === source.id)!;
    const level = skillLevelOf(source, Skill.SkyRumble);
    const cost = options.skills.find(s => s.skillId === Skill.SkyRumble)!.costs.mp;
    const drain = visibleOutgoingDamage({ source: caster, family: 'spell', coeff: 0.1,
      power: 15 * level, skillLevel: level, targetCount: rumble.length }) * 0.1;
    const lowManaPlayers = rumble.filter(unit => {
      if (unit.kind !== UnitKind.Player || pending && !pending.has(unit.id)) return false;
      const mp = estimateVisibleResources(caster, unit).attrs.mp;
      return mp > 0 && unit.attrs.mp <= unit.attrs.maxMp * 0.05 && mp <= cost + drain;
    });
    if (lowManaPlayers.length >= 2) return cast(Skill.SkyRumble, lowManaPlayers[0]);
  }
  if (path === Path.Thunder && teammates.filter(u => !u.flags.skipNextAction &&
      (!pending || pending.has(u.id))).length >= 2) {
    const focus = pool(Skill.ThunderEdict).find(u => u.kind === UnitKind.Player &&
      healthRatio(u) > 0.3 && healthRatio(u) <= 0.7 &&
      !statusesOf(u).some(s => s.id === Status.SeveredMeridians));
    if (focus) return cast(Skill.ThunderEdict, focus);
  }

  const group = pool(Skill.ThunderPrison);
  if (group.length >= 2) return cast(Skill.ThunderPrison, group[0]);
  const single = pool(Skill.FivefoldJudgment)[0];
  if (single) return cast(Skill.FivefoldJudgment, single);
  if (group[0]) return cast(Skill.ThunderPrison, group[0]);
  if (rumble[0]) return cast(Skill.SkyRumble, rumble[0]);
  return enemies[0] ? { type: CommandType.Attack, target: enemies[0].id } : { type: CommandType.Defend };
}
