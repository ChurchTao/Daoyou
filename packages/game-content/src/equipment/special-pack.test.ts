import { describe, expect, it } from 'vitest';
import data from './data/equipment-special.json' with { type: 'json' };
import {
  compileEquipmentArt,
  compileEquipmentEssence,
  compileRageGainPassive,
} from './special-compiler.js';
import { loadEquipmentSpecialPack } from '@daoyou/game-domain/equipment/authoring/special';

describe('equipment special configuration', () => {
  it('compiles changed numbers once into both metadata and executable effects', () => {
    const copy = structuredClone(data);
    copy.arts[0].rageCost = 35;
    copy.arts[0].effect.ratio = 0.3;
    copy.essences[5].effect.factor = 1.5;
    copy.rageGain.damagePercentScale = 80;
    const pack = loadEquipmentSpecialPack(copy);
    const art = compileEquipmentArt(pack.arts[0]);
    expect(art.rageCost).toBe(35);
    expect(art.skill.resourceCosts?.[0].amount).toBe(35);
    expect(art.skill.effects[0]).toMatchObject({ power: 'target.maxHp * 0.3' });
    expect(
      compileEquipmentEssence(pack.essences[5]).resourceGainFactors,
    ).toEqual({ 'combat.resource.rage': 1.5 });
    expect(
      compileRageGainPassive(1.5, pack.rageGain).hooks?.[0].effects[0],
    ).toMatchObject({
      amount:
        'floor(min(100, floor(floor(hpDamage / target.maxHp * 80) * 1.5)) * hitResourceFactor)',
    });
  });
});
