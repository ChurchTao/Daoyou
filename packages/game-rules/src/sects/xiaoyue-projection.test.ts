import { describe, expect, it } from 'vitest';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';

describe('啸岳岭经脉与人物投影', () => {
  it('钢牙只读取武器和衣甲的金元素，旧装备无元素时为零', () => {
    const build = towerReferenceBuild('xiaoyue', '渡劫', '圆满');
    build.equipment.weapon!.element = '金';
    build.equipment.armor!.element = '金';
    build.equipment.head!.element = '金';
    const original = structuredClone(build.equipment);
    const both = projectCharacterToCombatV6({ ...build, side: 0, slot: 0, resourcePolicy: 'full' });
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    expect(both.unit.combatFacts?.metalEquipmentCount).toBe(2);
    expect(build.equipment).toEqual(original);

    delete build.equipment.weapon!.element;
    delete build.equipment.armor!.element;
    const none = projectCharacterToCombatV6({ ...build, side: 0, slot: 0, resourcePolicy: 'full' });
    expect(none.ok).toBe(true);
    if (none.ok) expect(none.unit.combatFacts?.metalEquipmentCount).toBe(0);
  });
});
