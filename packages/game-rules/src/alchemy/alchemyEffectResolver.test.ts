import { describe, expect, it } from 'vitest';
import {
  normalizeAlchemyEffectRoute,
  resolveAlchemyEffects,
  validateAlchemyEffectRoute,
} from './alchemyEffectResolver.js';
import { buildPillToxicity } from './pillEffectScaling.js';

describe('alchemy effect resolver v4', () => {
  it('forces perfect pill toxicity to one and applies the appearance multiplier otherwise', () => {
    expect(buildPillToxicity('神品', 'perfect')).toBe(1);
    expect(buildPillToxicity('凡品', 'low')).toBe(54);
  });

  it('rejects malformed persisted routes instead of silently repairing them', () => {
    expect(() =>
      validateAlchemyEffectRoute({
        effects: [
          { key: 'detox', weight: 0.5 },
          { key: 'body_skin', weight: 0.7 },
        ],
      }),
    ).toThrow('未按权重降序');
    expect(() =>
      validateAlchemyEffectRoute({
        effects: [
          { key: 'detox', weight: 0.5 },
          { key: 'detox', weight: 0.5 },
        ],
      }),
    ).toThrow('重复效果');
    expect(() =>
      validateAlchemyEffectRoute({
        effects: [
          { key: 'detox', weight: 0.4 },
          { key: 'body_skin', weight: 0.3 },
          { key: 'insight', weight: 0.2 },
          { key: 'cultivation', weight: 0.1 },
        ],
      }),
    ).toThrow('一至三个效果');
    expect(() =>
      validateAlchemyEffectRoute({
        effects: [{ key: 'detox', weight: 0.5 }],
      }),
    ).toThrow('权重未归一化');
  });

  it('uses one primary and one reduced secondary effect', () => {
    const result = resolveAlchemyEffects({
      route: {
        effects: [
          { key: 'body_qi_blood', weight: 0.66 },
          { key: 'detox', weight: 0.34 },
        ],
      },
      quality: '玄品',
      appearance: 'middle',
    });
    expect(result.effectBreakdown).toMatchObject([
      { slot: 'primary', finalValue: 120 },
      { slot: 'secondary', finalValue: 15 },
    ]);
    expect(result.operations).toEqual([
      { type: 'advance_track', track: 'body.qi_blood', value: 120 },
      { type: 'change_gauge', gauge: 'pillToxicity', delta: -15 },
    ]);
  });

  it('only creates detox when the route explicitly contains detox', () => {
    const positive = resolveAlchemyEffects({
      route: { effects: [{ key: 'body_skin', weight: 1 }] },
      quality: '玄品',
      appearance: 'middle',
    });
    expect(positive.operations.at(-1)).toEqual({
      type: 'change_gauge',
      gauge: 'pillToxicity',
      delta: 30,
    });

    const detox = resolveAlchemyEffects({
      route: { effects: [{ key: 'detox', weight: 1 }] },
      quality: '玄品',
      appearance: 'middle',
    });
    expect(detox.operations).toEqual([
      { type: 'change_gauge', gauge: 'pillToxicity', delta: -45 },
    ]);
  });
});

it('灵兽修为路线与人物药效分离，不改变既有人物路线', () => {
  expect(
    normalizeAlchemyEffectRoute({
      effects: [
        { key: 'beast_cultivation', weight: 0.8 },
        { key: 'restore_hp', weight: 0.2 },
      ],
    }),
  ).toEqual({ effects: [{ key: 'beast_cultivation', weight: 1 }] });
  expect(
    normalizeAlchemyEffectRoute({
      effects: [
        { key: 'restore_hp', weight: 0.8 },
        { key: 'beast_cultivation', weight: 0.2 },
      ],
    }),
  ).toEqual({ effects: [{ key: 'restore_hp', weight: 1 }] });
  expect(() =>
    validateAlchemyEffectRoute({
      effects: [
        { key: 'beast_cultivation', weight: 0.8 },
        { key: 'restore_hp', weight: 0.2 },
      ],
    }),
  ).toThrow('不能混入人物药效');
});
