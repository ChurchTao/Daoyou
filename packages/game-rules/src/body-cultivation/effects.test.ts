import { createUnit, UnitKind } from '@daoyou/combat-core';
import { BODY_CULTIVATION_PACK } from '@daoyou/game-content/body-cultivation';
import { describe, expect, it } from 'vitest';
import { daoyouFormulas } from '../combat/daoyou/formulas.js';
import { bodyCultivationEffectValues } from './benefits.js';

const unit = (
  id: string,
  spellCultivate: number,
  resistSpellCultivate: number,
) =>
  createUnit(
    {
      id,
      name: id,
      side: 0,
      kind: UnitKind.Npc,
      level: 100,
      attrs: { hp: 100, speed: 10, spellCultivate, resistSpellCultivate },
    },
    0,
  );

describe('炼体效果展示', () => {
  it('封印基值修正与实际封印命中公式一致', () => {
    const effect = bodyCultivationEffectValues('organs', 15);
    if (effect.kind !== 'training') throw new Error('expected training effect');
    const baseline = daoyouFormulas.sealHitChance(
      unit('source', 0, 0),
      unit('target', 0, 0),
    );
    const attacking = daoyouFormulas.sealHitChance(
      unit('source', 15, 0),
      unit('target', 0, 0),
    );
    const resisting = daoyouFormulas.sealHitChance(
      unit('source', 0, 0),
      unit('target', 0, 15),
    );
    expect(effect.sealBasePercent).toBeCloseTo((attacking - baseline) * 100);
    expect(effect.sealBasePercent).toBeCloseTo((baseline - resisting) * 100);
  });
  it('自定义数据包的每级收益同步到展示', () => {
    const pack = structuredClone(BODY_CULTIVATION_PACK);
    pack.tracks.skin.benefit.perLevel = 2;
    expect(bodyCultivationEffectValues('skin', 5, pack)).toMatchObject({
      trainingLevel: 10,
    });
    const effect = bodyCultivationEffectValues('skin', 5, pack);
    if (effect.kind !== 'training') throw new Error('expected training effect');
    expect(effect.damagePercent).toBeCloseTo(25 / 3);
    expect(effect.damageFlat).toBeCloseTo(125 / 6);
    pack.tracks.qi_blood.benefit.hpRatioPerLevel = 0.01;
    pack.tracks.qi_blood.benefit.healLevelsPerPoint = 3;
    expect(bodyCultivationEffectValues('qi_blood', 15, pack)).toMatchObject({
      hpPercent: 15,
      healPower: 5,
    });
  });
});
