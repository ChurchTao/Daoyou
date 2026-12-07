import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { describe, expect, it } from 'vitest';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import type { CombatV6TrainingPlayerInput } from '@daoyou/game-domain/combat';
import type { SectBattleOpponent } from '@daoyou/game-domain/combat/challenges';
import { projectCharacterToCombatV6 } from '../projection/project-character.js';
import {
  createSectBattleHost,
  freezeSectNpcOpponent,
  SectBattleHost,
} from './host.js';

function player(id: string): CombatV6TrainingPlayerInput {
  const definition = COMBAT_V6_SECT_DEFINITIONS.youdu;
  const track = { level: 0, progress: 0 };
  const condition: CultivatorCondition = {
    version: 1,
    resources: { hp: { current: 100 }, mp: { current: 0 } },
    gauges: { pillToxicity: 0 },
    tracks: {
      tempering: {
        vitality: track,
        spirit: track,
        wisdom: track,
        speed: track,
        willpower: track,
      },
      marrowWash: track,
    },
    counters: {
      longTermPillUsesByRealm: {},
      cultivationPillUsesByRealm: {},
      longevityPillUsesByRealm: {},
    },
    statuses: [],
    timestamps: { lastRecoveryAt: '2026-09-08T00:00:00.000Z' },
  };
  return {
    cultivator: {
      id,
      name: id,
      realm: '炼气',
      realm_stage: '后期',
      attributes: {
        vitality: 10,
        strength: 10,
        spirit: 10,
        endurance: 10,
        speed: 10,
        willpower: 10,
      },
      condition,
    },
    sect: {
      version: 1,
      sectId: 'youdu',
      methods: Object.fromEntries(definition.methods.map((m) => [m.id, 1])),
      activePathId: definition.paths[0].id,
      meridianDepth: 0,
      meridianLoadouts: definition.paths.map((p) => ({
        pathId: p.id,
        nodeIds: [],
        revision: 0,
      })) as CombatV6TrainingPlayerInput['sect']['meridianLoadouts'],
    },
    equipment: {},
    manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
  };
}

function legacyOpponent(id: string): SectBattleOpponent {
  const projected = projectCharacterToCombatV6({
    ...player(id),
    side: 1,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) throw new Error('旧任务对手构筑无效');
  return {
    version: 'sect-v6-opponent-v4',
    enemyPlans: {},
    enemySources: {},
    units: [projected.unit],
    skills: projected.skills,
    statusDefs: projected.statusDefs,
  };
}

describe('宗门任务原生 V6 Host', () => {
  it('旧任务同门技能定义不同时，仍各自保留冻结的技能', () => {
    const opponent = legacyOpponent('enemy');
    const skill = opponent.skills[0]!;
    const changed = { ...skill, name: `${skill.name}·对手` };
    opponent.skills[0] = changed;
    opponent.units[0]!.skillOverrides = [changed];

    const host = createSectBattleHost(player('player'), opponent, 'full', 1);
    const units = host.runtimeSnapshot().input.units;
    const enemy = units.find((unit) => unit.side === 1)!;
    expect(
      units[0]!.skillOverrides?.find((item) => item.id === skill.id)?.name,
    ).toBe(skill.name);
    expect(
      enemy.skillOverrides?.find((item) => item.id === skill.id)?.name,
    ).toBe(changed.name);
  });

  it('小比与悬赏取名只改变显示名，任务和难度决定属性与行动', () => {
    const tournament = freezeSectNpcOpponent('weekly_tournament', 5, {
      difficulty: 'hard',
    });
    const named = freezeSectNpcOpponent('weekly_tournament', 5, {
      name: '同门名字',
      difficulty: 'hard',
    });
    expect(named).toEqual({
      ...tournament,
      units: [{ ...tournament.units[0], name: '同门名字' }],
    });
    const bounty = freezeSectNpcOpponent('weekly_bounty_battle', 5, {
      difficulty: 'hard',
    });
    const eliteBounty = freezeSectNpcOpponent('weekly_bounty_battle', 5, {
      difficulty: 'elite',
    });
    expect(bounty.units[0]!.attrs!.maxHp).toBeGreaterThan(
      tournament.units[0]!.attrs!.maxHp,
    );
    expect(eliteBounty.units[0]!.attrs!.maxHp).toBeGreaterThan(
      bounty.units[0]!.attrs!.maxHp,
    );
    expect(tournament.skills.map((skill) => skill.id)).toEqual(['duel.bolt']);
    expect(bounty.skills.map((skill) => skill.id)).toContain('duel.crush');
  });

  it('拒绝自身副本和错误版本，不能把旧快照当作新版恢复', () => {
    const input = player('player');
    expect(() =>
      createSectBattleHost(input, legacyOpponent(input.cultivator.id), 'full', 1),
    ).toThrow();
    const host = createSectBattleHost(
      input,
      freezeSectNpcOpponent('mine_patrol', 5),
      'full',
      1,
    );
    const snapshot = host.runtimeSnapshot();
    snapshot.input.versions!.contentVersion = 'combat-v6-dungeon-v1';
    expect(() => new SectBattleHost(snapshot, snapshot)).toThrow('版本');
  });
});
