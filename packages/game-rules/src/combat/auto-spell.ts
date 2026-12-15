import { isStanding } from '@daoyou/combat-core';
import type {
  CombatV6CommandOptions,
  Command,
  CommandPolicyView,
  Unit,
} from '@daoyou/combat-core/types';
import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import {
  WANQIAO_STATUS_ID as Echo,
  WANQIAO_PATH_ID as Mountain,
  WANQIAO_SKILL_ID as Song,
} from '@daoyou/game-content/sects/wanqiao';
import {
  WUXIANG_STATUS_ID as Mind,
  WUXIANG_SKILL_ID as Thought,
  WUXIANG_PATH_ID as Zen,
} from '@daoyou/game-content/sects/wuxiang';
import {
  AutoStrategySchema,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';
import type { AutoObservation } from './auto-observation.js';
import { estimateVisibleResources } from './auto-scoring.js';

const paths: string[] = [...Object.values(Mountain), ...Object.values(Zen)];
export const isSpellPolicy = (id: string) => paths.includes(id);
export const spellRetargetSkills = new Set<string>([
  Song.Resonate,
  Song.Ultimate,
  Song.Flow,
  Song.Wind,
  Thought.Strike,
  Thought.Burn,
]);

export function spellDefaultPolicy(unit: Unit, strategy?: AutoStrategy) {
  if (unit.kind !== 'player' || !strategy) return;
  const choices = unit.tags.includes('sect.wanqiao')
    ? Object.values(Mountain)
    : unit.tags.includes('sect.wuxiang')
      ? Object.values(Zen)
      : undefined;
  if (!choices) return;
  const encoded = JSON.stringify(AutoStrategySchema.parse(strategy));
  return choices.find(
    (id) => JSON.stringify(defaultAutoStrategy(id)) === encoded,
  );
}

// 保留通用规则表的治疗、护盾、战意和积息优先级，只细化默认战术的出手窗口。
export function refineSpellCommand(
  observation: AutoObservation,
  id: string,
  policy: string,
  options: CombatV6CommandOptions,
  command: Extract<Command, { type: 'skill' }>,
  view?: Pick<CommandPolicyView, 'pendingActionIds' | 'turnOrderIds'>,
): Extract<Command, { type: 'skill' }> {
  const source = observation.units.find((u) => u.id === id)!;
  const pool = (skill: string) => {
    const option = options.skills.find(
      (s) => s.skillId === skill && s.canExecuteNow,
    );
    return observation.units.filter(
      (u) => isStanding(u) && option?.selectableTargetIds.includes(u.id),
    );
  };
  const cast = (
    skillId: string,
    target: Unit,
  ): Extract<Command, { type: 'skill' }> => ({
    type: 'skill',
    skillId,
    targets: [target.id],
  });
  const has = (unit: Unit, status: string) =>
    statusesOf(unit).some((s) => s.id === status);
  const pending = (u: Unit) => !view || view.pendingActionIds.has(u.id);
  const skill = command.skillId;
  if (policy === Mountain.Resonance || policy === Mountain.Subtlety) {
    if (skill === Song.Ultimate || skill === Song.Resonate) {
      const enemies = pool(skill);
      if (enemies.length < 2) return command;
      const remaining = (u: Unit) =>
        estimateVisibleResources(source, u).attrs.hp +
        barriersOf(u).reduce((sum, b) => sum + b.current, 0);
      const target = enemies.sort(
        (a, b) => remaining(a) - remaining(b) || a.slot - b.slot,
      )[0];
      return cast(skill, target);
    }
    if (
      observation.round !== 1 ||
      (skill !== Song.Harmony && skill !== Song.Wind && skill !== Song.Flow)
    )
      return command;
    const allies = (key: string, buff: string) =>
      pool(key)
        .filter(
          (u) =>
            u.kind === 'player' &&
            u.id !== id &&
            !u.flags.skipNextAction &&
            !has(u, buff) &&
            u.attrs.physicalAtk > u.attrs.magicAtk,
        )
        .sort(
          (a, b) =>
            b.attrs.physicalAtk - a.attrs.physicalAtk || a.slot - b.slot,
        );
    const fighters = allies(Song.Wind, Echo.WindAlly);
    // 朔风持续五回合，已行动的主力也能从下回合开始获益。
    const wind = fighters.find(pending) ?? fighters[0];
    if (wind && policy === Mountain.Resonance) return cast(Song.Wind, wind);
    // 只用已公开的本回合顺序，不读取敌方速度。
    const order = view?.turnOrderIds ?? [];
    const firstEnemy = order.findIndex((key) =>
      observation.units.some(
        (u) =>
          u.id === key &&
          u.kind === 'player' &&
          isStanding(u) &&
          u.side !== source.side,
      ),
    );
    const flow =
      firstEnemy >= 0 &&
      allies(Song.Flow, Echo.FlowAlly).find(
        (u) => order.indexOf(u.id) > firstEnemy,
      );
    if (flow) return cast(Song.Flow, flow);
    if (wind) return cast(Song.Wind, wind);
    if (
      skill !== Song.Harmony &&
      options.skills.some((s) => s.skillId === Song.Harmony && s.canExecuteNow)
    )
      return cast(Song.Harmony, source);
    return command;
  }
  if (policy === Zen.Compassion && skill === Thought.Open) {
    const enemies = pool(Thought.Stars);
    if (enemies.length === 3)
      return cast(
        Thought.Stars,
        enemies.sort((a, b) => a.attrs.hp - b.attrs.hp)[0],
      );
  }
  if (
    policy === Zen.Wrath &&
    (skill === Thought.Strike || skill === Thought.Burn)
  ) {
    const enemies = pool(skill);
    const primary = enemies.find((u) => u.id === command.targets[0]);
    if (primary && primary.attrs.hp <= primary.attrs.maxHp * 0.2)
      return command;
    const target = enemies
      .filter(
        (u) =>
          u.kind === 'player' &&
          pending(u) &&
          ![Mind.Ice, Mind.SpenderIce, Mind.FollowUpIce].some((status) =>
            has(u, status),
          ),
      )
      .sort((a, b) => a.attrs.hp - b.attrs.hp || a.slot - b.slot)[0];
    if (target) return cast(skill, target);
  }
  return command;
}
