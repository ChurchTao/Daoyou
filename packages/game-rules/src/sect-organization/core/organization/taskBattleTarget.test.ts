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
