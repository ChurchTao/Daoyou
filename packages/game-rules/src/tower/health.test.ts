import { TOWER_MECHANICS_DATA as mechanics } from '@daoyou/game-content/authoring/tower';
import { type TowerBlessings } from '@daoyou/game-domain/tower';
import { expect, it } from 'vitest';
import { automaticCommands } from '../combat/auto.js';
import { applyCultivate, physicalBase } from '../combat/daoyou/formulas.js';
import { compileTowerEncounter } from './content.js';
import { buildTowerBlessingChoices } from './helpers.js';
import { createTowerHost, projectTowerPlayer } from './host.js';
import { towerReferenceBuild } from './reference-fixtures.js';
import { getTowerSeasonMeta } from './season.js';
import { createTowerWeek, TOWER_ENCOUNTERS } from './weekly.js';

const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));

it('代表楼层给玩家留出行动窗口并在三十回合内结束', () => {
  const sect = 'jiujie';
  const seed = 42;
  const priorities = [
    'spell', 'edge', 'crit', 'beast', 'iron', 'shell', 'vigor', 'haste', 'mend',
  ];
  for (const [realm, floor, min] of [
    ['金丹', 1, 2],
    ['金丹', 5, 3],
    ['渡劫', 20, 5],
  ] as const) {
    const player = towerReferenceBuild(sect, realm);
    const blessings: TowerBlessings = {};
    for (let clearedFloor = 0; clearedFloor < floor; clearedFloor++) {
      const chosen = buildTowerBlessingChoices({
        runId: `health-${sect}-${seed}`,
        clearedFloor,
        blessings,
        hasBeasts: true,
      }).sort(
        (a, b) => priorities.indexOf(a.id) - priorities.indexOf(b.id),
      )[0];
      if (chosen) blessings[chosen.id] = chosen.nextStacks;
    }
    const selected = {
      ...week,
      floors: week.floors.map((row) =>
        row.floor === floor
          ? {
              ...row,
              combinationId: 'warrior-armor-charge',
              formationId: 'solo' as const,
            }
          : row,
      ),
    };
    const host = createTowerHost(player, realm, floor, blessings, selected, seed);
    for (let turn = 0; turn < 30 && !host.finished; turn++) {
      const { input } = host.runtimeSnapshot();
      const commands = automaticCommands(
        host.state,
        host.playerId,
        input.skills ?? [],
        (id) => host.currentCommands(id),
        { statusDefs: input.statusDefs },
      );
      const command = commands.find((entry) => entry.unitId === host.playerId);
      const choice = host.preselectCommands(host.playerId).skills.find(
        (skill) => skill.skillId === 'jiujie.skill.thunderstorm' && skill.canExecuteNow,
      );
      if (command && choice?.selectableTargetIds.length) {
        command.command = {
          type: 'skill',
          skillId: choice.skillId,
          targets: choice.selectableTargetIds.slice(0, choice.targetCount),
        };
      }
      host.submitGroup(commands);
      host.resolveRound();
    }
    expect(host.finished, `${realm}/${floor}`).toBe(true);
    expect(host.trace().rounds.length, `${realm}/${floor}`).toBeGreaterThanOrEqual(min);
  }
});

it('满炼体均衡渡劫角色的三段暴击不能直接击杀满血末层首领', () => {
  const player = towerReferenceBuild('lingxiao', '渡劫');
  player.cultivator.attributes = {
    vitality: 322,
    strength: 322,
    spirit: 322,
    endurance: 322,
    speed: 321,
    willpower: 321,
  };
  const actor = projectTowerPlayer(player, { might: 3 }).unit;
  for (const candidate of TOWER_ENCOUNTERS.filter((e) =>
    e.kinds.some((k) => k === 'boss'),
  )) {
    const selected = {
      ...week,
      floors: week.floors.map((row) =>
        row.floor === 20 ? { ...row, ...candidate } : row,
      ),
    };
    const encounter = compileTowerEncounter('渡劫', 20, selected);
    const boss = encounter.units[0];
    // The opening burst includes the encounter's living guards. Removing them
    // first costs earlier actions and is not an opening one-action kill.
    const guards = encounter.units.filter((u) =>
      u.passives?.includes('tower.mirror-guard.target.0'),
    ).length;
    const guardFactor =
      1 - Math.min(guards, mechanics.guardStacks) * mechanics.guardReduction;
    const base = physicalBase(
      actor.attrs.physicalAtk!,
      boss.attrs.physicalDef!,
    );
    const burst = [0.75, 0.85, 0.95].reduce(
      (sum, coeff) =>
        sum +
        Math.floor(
          Math.floor(Math.floor(applyCultivate(base * coeff, 60)) * 2 * 1.1) *
            guardFactor,
        ),
      0,
    );
    expect(boss.attrs.maxHp, candidate.id).toBeGreaterThan(burst);
  }
});
