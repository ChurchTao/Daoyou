import { describe, expect, it } from 'vitest';
import { freezeSectNpcOpponent } from '../../../combat/sect/host.js';
import {
  readSectBattleTargetSnapshot,
  summarizeSectBattleTarget,
} from './taskBattleTarget.js';

describe('sect battle target snapshot', () => {
  it('keeps the foreign gate destination and preset portrait for a named opponent', () => {
    const target = readSectBattleTargetSnapshot({
      battleTarget: {
        schemaVersion: 2,
        kind: 'preset',
        sourceSectId: 'foreign-sect',
        sourceSectName: '外宗',
        lockedAt: '2026-07-29T08:00:00.000Z',
        challengeTitle: '悬赏令·讨伐',
        name: '名册姓名',
        description: '山门外的悬赏目标。',
        realm: '炼气',
        realmStage: '后期',
        seed: 1,
        contentVersion: 'combat-v6-sect-task-v1',
        resourcePolicy: 'persistent',
        opponent: freezeSectNpcOpponent('weekly_bounty_battle', 5, {
          name: '名册姓名',
          difficulty: 'hard',
        }),
      },
    });
    expect(target).toBeDefined();
    expect(summarizeSectBattleTarget(target!)).toMatchObject({
      kind: 'preset',
      name: '名册姓名',
      sectId: 'foreign-sect',
      sectName: '外宗',
      portrait: 'icon:cultivator-male-avatar',
    });
  });

  it('reads saved V6 cultivator targets', () => {
    const target = {
      schemaVersion: 2,
      kind: 'cultivator',
      sourceCultivatorId: '1e05106f-b997-4c77-a523-4a5191dc3f24',
      sourceSectId: 'source-sect',
      sourceSectName: '来源宗门',
      lockedAt: '2026-07-29T08:00:00.000Z',
      challengeTitle: '悬赏令·讨伐',
      name: '锁定目标',
      description: '领取时锁定的外宗目标。',
      realm: '金丹',
      realmStage: '后期',
      seed: 1,
      contentVersion: 'combat-v6-sect-task-v1',
      resourcePolicy: 'full',
      opponent: {
        version: 'sect-v6-opponent-v4',
        enemyPlans: {},
        enemySources: {},
        units: [{ id: 'opponent', kind: 'player', side: 1 }],
        skills: [],
        statusDefs: [],
      },
    };
    const restored = readSectBattleTargetSnapshot({ battleTarget: target });
    expect(restored).toEqual(target);
    expect(summarizeSectBattleTarget(restored!)).toEqual({
      kind: 'cultivator',
      name: '锁定目标',
      description: '领取时锁定的外宗目标。',
      realm: '金丹',
      realmStage: '后期',
      sectId: 'source-sect',
      sectName: '来源宗门',
    });
  });

  it('does not accept retired task builds', () => {
    expect(
      readSectBattleTargetSnapshot({
        battleTarget: {
          schemaVersion: 1,
          kind: 'preset',
          combatant: { legacy: true },
        },
      }),
    ).toBeUndefined();
  });
});
