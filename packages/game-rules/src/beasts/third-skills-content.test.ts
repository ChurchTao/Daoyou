import {
  BEAST_PROGRESSION,
  BEAST_SPECIES,
} from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import { expect, it } from 'vitest';
import { generateCapturedBeast } from './generator.js';
import {
  beastAttributes,
  beastPanel,
  projectBeastRoster,
} from './projection.js';

const id = '00000000-0000-4000-8000-000000000001';
function beast(skills: string[], level = 60) {
  return {
    ...generateCapturedBeast(id, id, BEAST_SPECIES[0].id, level, 42),
    skills,
    skillSlotCapacity: skills.length,
  };
}
it('特殊技能按来源开放灵印并允许跨物种投影', () => {
  for (const name of [
    'sweeping-strike',
    'spirit-surge',
    'spirit-conversion',
    'wind-pursuit',
    'golden-strike',
    'eightfold-flame',
  ]) {
    const skillId = `beast.${name}`;
    expect(Boolean(findItemDefinition(`book.${skillId}`))).toBe(
      name === 'sweeping-strike',
    );
    const b = beast([skillId]);
    const [unit] = projectBeastRoster(
      {
        beasts: [b],
        lineup: { carriedBeastIds: [id], leadBeastId: id, revision: 0 },
      },
      id,
      0,
      0,
    );
    expect([...unit.skills!, ...unit.passives!]).toContain(skillId);
    expect(unit.tags).toEqual([`beastSpecies.${b.speciesId}`]);
  }
});
it('宝相只转换魔力贡献，展示与战斗面板一致', () => {
  for (const level of [0, 60, 180]) {
    const b = beast(['beast.spirit-conversion', 'beast.innate-wisdom'], level);
    b.allocatedAttributes.magic = 80;
    const attrs = beastAttributes(b),
      rule = BEAST_PROGRESSION.panel;
    const base = beastPanel({ ...b, skills: [], skillSlotCapacity: 0 });
    const panel = beastPanel(b);
    expect(panel.magicAtk).toBe(
      Math.floor(level * b.aptitudes.mana * rule.magicAtk.aptitudeCoefficient) +
        Math.floor(attrs.magic * 0.4),
    );
    expect(panel.mp).toBe(
      Math.floor(
        level * b.aptitudes.mana * rule.mana.aptitudeCoefficient +
          attrs.magic * b.growth * rule.mana.attributeCoefficient * 0.5,
      ),
    );
    const magicDefAttributes = Object.entries(
      rule.magicDef.attributeCoefficients,
    ).reduce(
      (sum, [key, coefficient]) =>
        sum + attrs[key as keyof typeof attrs] * coefficient,
      0,
    );
    expect(panel.magicDef).toBe(
      Math.floor(
        level * b.aptitudes.mana * rule.magicDef.aptitudeCoefficient +
          magicDefAttributes * b.growth +
          attrs.magic * Math.max(0, b.growth - 0.3),
      ),
    );
    expect(panel.maxMp).toBe(panel.mp);
    expect(panel.hp).toBe(base.hp);
    expect(panel.physicalAtk).toBe(base.physicalAtk);
    expect(b.allocatedAttributes.magic).toBe(80);
  }
});
