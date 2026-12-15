import { isStanding, skillOf, statusCandidates } from '@daoyou/combat-core';
import { CommandType, UnitKind } from '@daoyou/combat-core/enums';
import { skillReadModel } from '@daoyou/combat-core/read-model';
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
  const ally = cleanse && pool(Skill.ClarityRite).find(unit => statusCandidates(
    { state: observation, statusDefs: statuses }, unit, cleanse.selection, { source, mode: 'eligible' },
  ).length > 0);
  if (ally) return cast(Skill.ClarityRite, ally);

  const enemies = standing.filter(unit => options.attackTargetIds.includes(unit.id));
  if (path === Path.Law && state.round <= 3 && healthRatio(source) >= 0.5 &&
      !statusesOf(source).some(status => status.id === Status.Lightning) &&
      enemies.filter(unit => healthRatio(unit) >= 0.5).length >= 3 &&
      eligible.get(Skill.DrawLightning)?.has(source.id))
    return cast(Skill.DrawLightning, source);

  const rumble = pool(Skill.SkyRumble);
  // 只用公开法力条判断。灵兽和普通怪有法力条也不代表依赖施法。
  if (path === Path.Thunder && !source.skillUses?.[Skill.SkyRumble]) {
    const lowManaPlayers = rumble.filter(unit => unit.kind === UnitKind.Player &&
      unit.attrs.mp > 0 && unit.attrs.mp <= unit.attrs.maxMp / 4);
    if (lowManaPlayers.length >= 2) return cast(Skill.SkyRumble, lowManaPlayers[0]);
  }

  const group = pool(Skill.ThunderPrison);
  if (group.length >= 2) return cast(Skill.ThunderPrison, group[0]);
  const single = pool(Skill.FivefoldJudgment)[0];
  if (single) return cast(Skill.FivefoldJudgment, single);
  if (group[0]) return cast(Skill.ThunderPrison, group[0]);
  if (rumble[0]) return cast(Skill.SkyRumble, rumble[0]);
  return enemies[0] ? { type: CommandType.Attack, target: enemies[0].id } : { type: CommandType.Defend };
}
