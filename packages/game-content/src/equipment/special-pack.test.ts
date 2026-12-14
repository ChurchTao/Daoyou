import { describe, expect, it } from 'vitest';
import data from './data/equipment-special.json' with { type: 'json' };
import {
  compileEquipmentEssence,
  compileRageGainPassive,
} from './special-compiler.js';
import { loadEquipmentCombatPack } from './combat-pack.js';

describe('equipment special configuration', () => {
  it('compiles changed numbers once into both metadata and executable effects', () => {
    const copy = structuredClone(data);
    copy.arts[0].rageCost = 35;
    Object.assign(copy.arts[0].combat.effects[0], { power: 'target.maxHp * 0.3' });
    copy.essences[5].effect.factor = 1.5;
    copy.rageGain.damagePercentScale = 80;
    const pack = loadEquipmentCombatPack(copy);
    const art = pack.arts[0];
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

  it('keeps the catalog identity, rage cost and command domain at the equipment boundary', () => {
    for (const field of [
      { id: 'dao_equipment.skill.other' },
      { resourceCosts: [{ resourceId: 'combat.resource.rage', amount: 1 }] },
      { tags: ['support'] },
    ]) {
      const input = structuredClone(data);
      Object.assign(input.arts[0].combat, field);
      expect(() => loadEquipmentCombatPack(input)).toThrow('arts.0');
    }
  });
});
