import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import type { PillSpec } from '@daoyou/game-domain/consumables';
import { describe, expect, it } from 'vitest';
import { resolveAlchemyEffects } from '../alchemy/alchemyEffectResolver.js';
import { buildSpiritFruitSpec } from '../spirit-field/spiritFruit.js';
import { beastFoodCultivation, previewBeastFeeding } from './feeding.js';
import { generateCapturedBeast } from './generator.js';
import { gainBeastExp, nextBeastExp } from './progression.js';
import { beastVitals } from './projection.js';

const id = '00000000-0000-4000-8000-000000000001';
const born = () => generateCapturedBeast(id, id, BEAST_SPECIES[0].id, 0, 42);
function pill(
  appearance: 'low' | 'middle' | 'high' | 'perfect',
  fitMultiplier = 1,
): PillSpec {
  return {
    kind: 'pill',
    family: 'beast_cultivation',
    operations: resolveAlchemyEffects({
      quality: '神品',
      appearance,
      fitMultiplier,
      route: { effects: [{ key: 'beast_cultivation', weight: 1 }] },
    }).operations,
    consumeRules: { scene: 'out_of_battle_only', quotaCategory: 'none' },
    alchemyMeta: {
      source: 'improvised',
      sourceMaterials: [],
      stability: 70,
      toxicityRating: 0,
      tags: [],
      appearance,
      version: 4,
    },
  };
}

describe('灵兽修为养成与喂养', () => {
  it('累计预算与逐级成长一致，保留主人等级上限', () => {
    const total = Array.from({ length: 180 }, (_, level) =>
      nextBeastExp(level),
    ).reduce((a, b) => a + b, 0);
    expect(total).toBe(1304070);
    expect(gainBeastExp(born(), total - 1, 180).level).toBe(179);
    expect(gainBeastExp(born(), total, 180)).toMatchObject({
      level: 180,
      exp: 0,
      unallocatedPoints: 950,
    });
    expect(gainBeastExp(born(), total, 35)).toMatchObject({
      level: 35,
      exp: 0,
      unallocatedPoints: 225,
    });
  });
  it('神品中品丹约18颗升满，拒绝多余整颗并预览最后一颗损耗', () => {
    expect(
      previewBeastFeeding(born(), pill('middle'), 17, 180).beast.level,
    ).toBeLessThan(180);
    expect(previewBeastFeeding(born(), pill('middle'), 18, 180)).toMatchObject({
      beast: { level: 180 },
      gained: 1304070,
      wasted: 45930,
      maxQuantity: 18,
    });
    expect(() => previewBeastFeeding(born(), pill('middle'), 19, 180)).toThrow(
      '最多需要18颗',
    );
    const capped = gainBeastExp(born(), 100000, 10);
    expect(() => previewBeastFeeding(capped, pill('middle'), 1, 10)).toThrow(
      '等级上限',
    );
  });
  it('拒绝人物药效、异常数值与无效数量', () => {
    expect(
      beastFoodCultivation(
        buildSpiritFruitSpec({ family: 'cultivation', quality: '神品' }),
      ),
    ).toBe(0);
    for (const value of [NaN, Infinity, -1, 0, 1.5, 112126]) {
      expect(
        beastFoodCultivation({
          ...pill('middle'),
          operations: [{ type: 'gain_beast_cultivation', value }],
        }),
      ).toBe(0);
    }
    for (const quantity of [0, -1, 1.5, 100, NaN])
      expect(() =>
        previewBeastFeeding(born(), pill('middle'), quantity, 180),
      ).toThrow('数量');
  });
  it('复合丹按灵兽上限和缺口恢复血蓝，延寿以外的人物效果跳过', () => {
    const beast = { ...born(), vitals: { hp: 1, mp: 0 } };
    const { maxHp, maxMp } = beastVitals(beast);
    const restorative: PillSpec = {
      ...pill('middle'),
      family: 'hybrid',
      operations: [
        {
          type: 'restore_resource',
          resource: 'hp',
          mode: 'percent',
          value: 0.5,
        },
        {
          type: 'restore_resource',
          resource: 'mp',
          mode: 'flat',
          value: maxMp,
        },
        { type: 'change_gauge', gauge: 'pillToxicity', delta: 40 },
        { type: 'advance_track', track: 'marrow_wash', value: 100 },
      ],
    };
    const fed = previewBeastFeeding(beast, restorative, 1, 0);
    expect(fed).toMatchObject({
      beast: {
        vitals: { hp: 1 + Math.floor(maxHp * 0.5), mp: maxMp },
        revision: beast.revision + 1,
      },
      hpRestored: Math.floor(maxHp * 0.5),
      mpRestored: maxMp,
      maxQuantity: 2,
    });
    expect(() => previewBeastFeeding(beast, restorative, 3, 0)).toThrow(
      '最多需要2颗',
    );
    const restored = previewBeastFeeding(beast, restorative, 2, 0).beast;
    expect(() => previewBeastFeeding(restored, restorative, 1, 0)).toThrow(
      '当前无法恢复',
    );
    expect(() =>
      previewBeastFeeding(
        born(),
        {
          ...restorative,
          operations: [
            { type: 'advance_track', track: 'marrow_wash', value: 100 },
          ],
        },
        1,
        0,
      ),
    ).toThrow('不能用于喂养');
  });
});
