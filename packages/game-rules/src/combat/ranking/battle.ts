import { projectAssistant, assistantPartySize } from '../assistants.js';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import { withAutoPermissions } from '../auto-v2-command.js';
import type { RankingBattleInput } from '@daoyou/game-domain/combat/challenges';

import { playerAppearances } from '../unit-appearance.js';

import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

import { automaticCommands } from '../auto.js';

import {
  replayRound,
  startReplayTimeline,
} from '../replay-timeline.js';

import { BEAST_STATUS_DEFS, BEAST_SKILLS } from '@daoyou/game-content/beasts';

import { projectBeastRoster } from '../../beasts/projection.js';

import { createBattle } from '@daoyou/combat-core/session';

import { type CreateBattleInput, type SkillDef, type StatusDef } from '@daoyou/combat-core/types';

import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';

import { projectCharacterToCombatV6 } from '../projection/project-character.js';

import { characterBattleSkills } from '../projection/character-battle-skills.js';

import { daoyouRulesetV6 } from '../daoyou/index.js';
import { PVP_FATIGUE_RULESET_VERSION } from '../pvp.js';

import type { FrozenAutoV2 } from '@daoyou/game-domain/combat/auto';

import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';

export function compileRankingBattle(
  players: [CombatV6TrainingPlayerInput, CombatV6TrainingPlayerInput],
  seed: number,
  formations: [readonly (string | null)[], readonly (string | null)[]] = [
    [],
    [],
  ],
): RankingBattleInput {
  if (players[0].cultivator.id === players[1].cultivator.id)
    throw new Error('不能挑战自己');
  const units: CreateBattleInput['units'] = [];
  const skills = new Map<string, SkillDef>(BEAST_SKILLS.map((s) => [s.id, s]));
  const statuses = new Map<string, StatusDef>(
    BEAST_STATUS_DEFS.map((s) => [s.id, s]),
  );
  const autoStrategies: Record<string, FrozenAutoV2> = {};
  function merge<T extends { id: string }>(map: Map<string, T>, values: T[]) {
    for (const value of values) {
      if (
        map.has(value.id) &&
        JSON.stringify(map.get(value.id)) !== JSON.stringify(value)
      )
        throw new Error(`战斗定义冲突：${value.id}`);
      map.set(value.id, value);
    }
  }
  const unitAppearances = {
    ...playerAppearances(players[0]),
    ...playerAppearances(players[1]),
  };
  players.forEach((player, index) => {
    const side = index as 0 | 1;
    const p = projectCharacterToCombatV6({
      ...player,
      side,
      slot: 0,
      resourcePolicy: 'full',
    });
    if (!p.ok) throw new Error('天骄榜构筑无法编译');
    if (player.autoStrategy) autoStrategies[p.unit.id!] = player.autoStrategy;
    units.push(
      characterBattleSkills(p.unit, p.skills, skills),
      ...projectBeastRoster(
        player.beasts,
        p.unit.id!,
        side,
        0,
        p.unit.level,
        'full',
      ).filter((b) => !b.benched),
    );
    merge(statuses, p.statusDefs);
    const slots = formations[side];
    assistantPartySize(slots);
    const people = new Set<string>();
    for (const [i, id] of slots.entries()) {
      if (!id) continue;
      const a = projectAssistant(p.unit.level!, id, i + 1);
      if (people.has(a.personId)) throw new Error('助战重复');
      people.add(a.personId);
      const unitId = `${id}.side${side}`;
      units.push(
        characterBattleSkills({ ...a.unit, id: unitId, side }, [], skills),
      );
      merge(statuses, a.statusDefs);
      autoStrategies[unitId] = a.strategy;
      unitAppearances[unitId] = {
        icon: ASSISTANT_PACK.characters.find((c) => c.id === id)!.avatarIcon,
      };
    }
  });
  return structuredClone({
    unitAppearances,
    seed,
    units,
    skills: [...skills.values()],
    statusDefs: [...statuses.values()],
    autoStrategies,
    versions: {
      ...COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      autoPolicyVersion: AUTO_POLICY_VERSION,
      rulesetVersion: PVP_FATIGUE_RULESET_VERSION,
      contentVersion: 'combat-v6-ranking-v1',
    },
  });
}

/** Both sides plan from the same observation boundary; timeout filling stays separate. */
export function simulateRankingBattle(input: RankingBattleInput) {
  const strategies =
    input.versions.autoPolicyVersion === AUTO_POLICY_VERSION
      ? input.autoStrategies
      : undefined;
  const battle = createBattle({
    ...structuredClone(input),
    ruleset: withAutoPermissions(daoyouRulesetV6, strategies),
  });
  const statuses = input.statusDefs ?? [];
  const timeline = startReplayTimeline(
    battle.snapshot(),
    statuses,
    battle.log().length - 1,
    input.unitAppearances,
  );
  const rounds = [];
  while (!battle.finished) {
    const state = battle.snapshot();
    const commands = state.units
      .filter((unit) => unit.kind === 'player')
      .flatMap((unit) =>
        automaticCommands(
          state,
          unit.id,
          input.skills ?? [],
          (id) => battle.queryCommands(id, 'current'),
          { statusDefs: statuses, strategies },
        ),
      );
    for (const entry of commands) battle.submit(entry.unitId, entry.command);
    rounds.push({
      round: state.round,
      commands: battle
        .snapshot()
        .units.flatMap((u) =>
          u.command ? [{ unitId: u.id, command: u.command }] : [],
        ),
    });
    const recording = replayRound(
      timeline,
      battle.snapshot(),
      statuses,
      battle.log().length - 1,
    );
    battle.lockAndResolve(recording.capture);
    recording.finish(battle.snapshot(), battle.log().length - 1);
  }
  return {
    seed: input.seed,
    initialUnits: input.units,
    skills: input.skills ?? [],
    statusDefs: statuses,
    rounds,
    events: [...battle.log()],
    timeline,
    finalState: battle.snapshot(),
  };
}
