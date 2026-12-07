import type { Consumable } from '@daoyou/game-domain/character';
import { describe, expect, it } from 'vitest';
import { canUseDungeonFood } from './rest.js';

const pill: Consumable = {
  name: '回灵丹',
  type: '丹药',
  quantity: 1,
  spec: {
    kind: 'pill',
    family: 'mana',
    operations: [
      { type: 'restore_resource', resource: 'mp', mode: 'flat', value: 30 },
    ],
    consumeRules: { scene: 'out_of_battle_only', quotaCategory: 'none' },
    alchemyMeta: {
      source: 'improvised',
      sourceMaterials: [],
      stability: 80,
      toxicityRating: 0,
      tags: [],
    },
  },
};

describe('秘境休整用药边界', () => {
  it('仅在允许的探索和战间阶段服药', () => {
    for (const [mode, rest, blocked] of [
      ['mystery', 'LOOTING', 'WAITING_BATTLE'],
      ['exorcism', 'WAITING_BATTLE', 'LOOTING'],
    ] as const) {
      for (const status of ['EXPLORING', rest]) {
        expect(canUseDungeonFood({ mode, status }, pill)).toBe(true);
        expect(
          canUseDungeonFood({ mode, status, activeBattleId: 'battle' }, pill),
        ).toBe(false);
      }
      for (const status of [
        blocked,
        'IN_BATTLE',
        'SETTLING',
        'RECOVERABLE_ERROR',
        'FINISHED',
      ]) {
        expect(canUseDungeonFood({ mode, status }, pill)).toBe(false);
      }
    }
  });
  it('允许储物袋的人物丹药和灵果，包括护脉复合丹及单独延寿，灵兽口粮除外', () => {
    if (pill.spec.kind !== 'pill') throw new Error('fixture');
    const run = { mode: 'mystery', status: 'LOOTING' } as const;
    expect(
      canUseDungeonFood(run, {
        spec: {
          ...pill.spec,
          operations: [
            ...pill.spec.operations,
            {
              type: 'add_status',
              status: 'protect_meridians',
              usesRemaining: 1,
            },
            { type: 'change_gauge', gauge: 'pillToxicity', delta: 1 },
          ],
        },
      }),
    ).toBe(true);
    expect(
      canUseDungeonFood(run, {
        spec: {
          kind: 'spirit_fruit',
          family: 'longevity',
          source: { kind: 'spirit_field', version: 1 },
          consumeRules: pill.spec.consumeRules,
          operations: [{ type: 'increase_lifespan', value: 1 }],
        },
      }),
    ).toBe(true);
    expect(
      canUseDungeonFood(run, {
        spec: {
          ...pill.spec,
          operations: [{ type: 'gain_beast_cultivation', value: 100 }],
        },
      }),
    ).toBe(false);
  });
});
