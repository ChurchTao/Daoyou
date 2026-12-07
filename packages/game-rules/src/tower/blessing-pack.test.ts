import { projectTowerPlayer } from './host.js';
import { describe, expect, it } from 'vitest';
import {
  loadTowerBlessingsPack,
  compileTowerBlessingDefinitions,
} from '@daoyou/game-content/tower';
import { TOWER_BLESSINGS_DATA as raw } from '@daoyou/game-content/authoring/tower';

const player = {
  cultivator: {
    id: 'p',
    name: '基准',
    realm: '金丹' as const,
    realm_stage: '中期' as const,
    attributes: {
      vitality: 90,
      strength: 160,
      spirit: 60,
      endurance: 90,
      speed: 90,
      willpower: 120,
    },
  },
  equipment: {},
  manuals: {
    version: 1 as const,
    revision: 0,
    learned: [],
    build: { slots: [] },
  },
};
describe('可叠加的通用祝福', () => {
  it('物攻、气血和承伤可以同时叠层，不改输入', () => {
    const before = structuredClone(player);
    const base = projectTowerPlayer(player, {}).unit;
    const buffed = projectTowerPlayer(player, {
      might: 3,
      vigor: 2,
      shell: 2,
    }).unit;
    expect(buffed.attrs.physicalAtk).toBe(Math.floor(base.attrs.physicalAtk * 1.36));
    expect(buffed.attrs.magicAtk).toBe(base.attrs.magicAtk);
    expect(buffed.attrs.maxHp).toBe(Math.floor(base.attrs.maxHp * 1.24));
    expect(buffed.attrs.hp).toBe(buffed.attrs.maxHp);
    expect(buffed.passives).toContain('tower.blessing.shell');
    expect(player).toEqual(before);
  });
  it('说明来自配置，重复 ID 被拒绝', () => {
    const changed = structuredClone(raw);
    changed.blessings[0].description = '物攻三成';
    const pack = loadTowerBlessingsPack(changed);
    expect(compileTowerBlessingDefinitions(pack).might.description).toBe(
      '物攻三成',
    );
    changed.blessings[1].id = changed.blessings[0].id;
    expect(() => loadTowerBlessingsPack(changed)).toThrow('唯一');
  });
});
