import { statusesOf } from '@daoyou/combat-core/units';
import {
  effectiveSpeed,
  isOrdinarySchoolSeal,
  isStanding,
  recoverableHp,
  statusCandidates,
} from '@daoyou/combat-core';
import { CommandType, UnitKind } from '@daoyou/combat-core/enums';
import type {
  BattleState,
  CombatV6CommandOptions,
  Command,
  StatusDef,
  Unit,
} from '@daoyou/combat-core/types';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { JIUJIE_STATUS_ID } from '@daoyou/game-content/sects/jiujie';
import { WANQIAO_STATUS_ID } from '@daoyou/game-content/sects/wanqiao';
import { WUXIANG_STATUS_ID } from '@daoyou/game-content/sects/wuxiang';
import { publicHpRatio } from './auto-observation.js';
import { PVP_FATIGUE_RULESET_VERSION } from './pvp.js';
import {
  DALEIYIN_PATH_ID as Path,
  DALEIYIN_SKILL_ID as Skill,
  DALEIYIN_STATUS_ID as Status,
  DALEIYIN_V6_DEFINITION,
} from '@daoyou/game-content/sects/daleiyin';
import {
  AutoStrategySchema,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';

const castingBuffs = new Set<string>([
  JIUJIE_STATUS_ID.Lightning, WUXIANG_STATUS_ID.Open, WANQIAO_STATUS_ID.Harmony,
  WANQIAO_STATUS_ID.FlowSelf, WANQIAO_STATUS_ID.WindSelf,
]);

export function daleiyinDefaultPolicy(
  unit: Unit,
  strategy: AutoStrategy | undefined,
) {
  if (
    unit.kind !== UnitKind.Player ||
    !unit.tags.includes('sect.daleiyin') ||
    !strategy
  )
    return;
  const normalized = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(Path).find(
    (pathId) => JSON.stringify(defaultAutoStrategy(pathId)) === normalized,
  );
}

type DefaultCommand = Extract<Command, { type: 'skill' | 'attack' | 'defend' }>;
const ratio = (unit: Unit) => unit.attrs.hp / recoverableHp(unit);
const cleanseSkill = DALEIYIN_V6_DEFINITION.skills.find(entry => entry.definition.id === Skill.Cleanse)?.definition;
const cleanseSelection = cleanseSkill?.effects.find(effect => effect.type === 'changeStatuses')?.selection;

export function chooseDaleiyinDefault(
  state: BattleState,
  source: Unit,
  path: string,
  options: CombatV6CommandOptions,
  statusDefs: ReadonlyMap<string, StatusDef>,
  pending?: ReadonlySet<string>,
  transferCounts?: ReadonlyMap<string, number>,
  turnOrderIds?: readonly string[],
): DefaultCommand {
  const standing = state.units.filter(isStanding);
  const allies = standing.filter(
    (unit) => unit.kind === UnitKind.Player && unit.side === source.side,
  );
  const enemies = standing.filter((unit) => unit.side !== source.side);
  const publicEnemyBars = state.versions.rulesetVersion === PVP_FATIGUE_RULESET_VERSION ||
    enemies.some(unit => unit.kind === UnitKind.Player);
  const enemyRatio = publicEnemyBars ? publicHpRatio : ratio;
  const sortEnemyHp = (a: Unit, b: Unit) => enemyRatio(a) - enemyRatio(b) || a.slot - b.slot;
  const protectable = (target: Unit) =>
    !statusesOf(target).some((status) => status.kind === Status.Guard);
  const canAct = (target: Unit) =>
    !target.flags.skipNextAction && (pending?.has(target.id) ?? true);
  const sortHp = (a: Unit, b: Unit) => ratio(a) - ratio(b) || a.slot - b.slot;
  function selectable(id: string) {
    const option = options.skills.find(
      (skill) => skill.skillId === id && skill.canExecuteNow,
    );
    return option
      ? state.units.filter((unit) =>
          option.selectableTargetIds.includes(unit.id),
        )
      : [];
  }
  const cast = (skillId: string, target?: Unit): DefaultCommand => ({
    type: CommandType.Skill,
    skillId,
    targets: target ? [target.id] : [],
  });
  const downed = (id: string) =>
    selectable(id)
      .filter((target) => target.flags.downed)
      .sort(
        (a, b) => Number(canAct(b)) - Number(canAct(a)) || a.slot - b.slot,
      )[0];
  if (allies.some((unit) => ratio(unit) <= 0.4)) {
    const absolute = downed(Skill.Ultimate);
    if (absolute) return cast(Skill.Ultimate, absolute);
  }
  const revive = downed(Skill.Revive);
  if (revive) return cast(Skill.Revive, revive);

  const negativeStatuses = (target: Unit) => cleanseSelection
    ? statusCandidates({ state, statusDefs }, target, cleanseSelection, { source, skill: cleanseSkill, mode: 'ordered' }) : [];
  const sealed = (target: Unit) =>
    isStanding(target) &&
    target.kind === UnitKind.Player &&
    canAct(target) &&
    negativeStatuses(target).some((status) =>
      isOrdinarySchoolSeal(statusDefs.get(status.id)),
    );
  if (path === Path.Vigil && ratio(source) > 0.45) {
    const transfer = selectable(Skill.Transfer)
      .filter(
        (target) =>
          sealed(target) &&
          (transferCounts ? transferCounts.get(target.id) ?? 0
            : negativeStatuses(target).length) >=
            2,
      )
      .sort(sortHp)[0];
    if (transfer) return cast(Skill.Transfer, transfer);
  }
  const cleanse = selectable(Skill.Cleanse).filter(sealed).sort(sortHp)[0];
  if (cleanse) return cast(Skill.Cleanse, cleanse);

  const lowAllies = (limit: number) =>
    allies.filter((unit) => ratio(unit) <= limit);
  const guardTargets = () =>
    selectable(Skill.Guard)
      .filter(
        (target) => target.kind === UnitKind.Player && protectable(target),
      )
      .sort(sortHp);
  if (
    path === Path.Mercy &&
    lowAllies(0.5).length >= 3 &&
    selectable(Skill.Rain).length
  )
    return cast(Skill.Rain);
  const isMercy = path === Path.Mercy;
  if (
    lowAllies(isMercy ? 0.45 : 0.4).length ||
    lowAllies(isMercy ? 0.7 : 0.65).length >= 2
  ) {
    const heal = selectable(Skill.Heal)
      .filter((target) => target.kind === UnitKind.Player)
      .sort(sortHp)[0];
    if (heal) return cast(Skill.Heal, heal);
  }
  // 先救低血队友。只有敌方全员都公开展示法系增益时，才跳过预防性物防。
  const guardUseful = enemies.some(unit => !statusesOf(unit).some(s => castingBuffs.has(s.id)));
  if (isMercy && guardUseful) {
    const guard = guardTargets().filter((target) => ratio(target) <= 0.8);
    if (guard.length >= 2) return cast(Skill.Guard, guard[0]);
  } else if (!isMercy) {
    if (guardUseful && enemies.some(unit => unit.kind === UnitKind.Player || unit.tags.includes('enemy.boss'))) {
      const guard = guardTargets().find(target => ratio(target) <= 0.7);
      if (guard) return cast(Skill.Guard, guard);
    }
    const order = turnOrderIds ?? [];
    const fastestEnemy = order.findIndex((id) =>
      enemies.some((unit) => unit.id === id && unit.kind === UnitKind.Player),
    );
    const slow =
      fastestEnemy < 0
        ? undefined
        : selectable(Skill.Speed)
            .filter(
              (unit) =>
                !statusesOf(unit).some((status) => status.kind === Status.Speed) &&
                order.indexOf(unit.id) > fastestEnemy,
            )
            .sort(
              (a, b) =>
                effectiveSpeed(b) - effectiveSpeed(a) || a.slot - b.slot,
            )[0];
    if (slow) return cast(Skill.Speed, slow);
  }
  const bell = selectable(Skill.Bell).sort(sortEnemyHp)[0];
  if (bell) return cast(Skill.Bell, bell);
  const enemy = enemies
    .filter((unit) => options.attackTargetIds.includes(unit.id))
    .sort(sortEnemyHp)[0];
  return enemy
    ? { type: CommandType.Attack, target: enemy.id }
    : { type: CommandType.Defend };
}
