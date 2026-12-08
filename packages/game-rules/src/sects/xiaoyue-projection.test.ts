import { expect, it } from 'vitest';
import { XIAOYUE_V6_DEFINITION as definition } from '@daoyou/game-content/sects/xiaoyue';
import { compileSectDefinitionV6 } from './compiler.js';
import { xiaoyueProgress } from './xiaoyue-fixtures.js';

it('永久物攻、封抗、速度和两卷气血由各自心法独立进入构筑', () => {
  const result = compileSectDefinitionV6({ definition, progress: xiaoyueProgress(120), characterLevel: 180 });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.projection.panel).toEqual([
    { attr: 'physicalAtk', mode: 'add', value: 60 },
    { attr: 'sealResist', mode: 'add', value: 60 },
    { attr: 'speed', mode: 'add', value: 36 },
    { attr: 'maxHp', mode: 'add', value: 240 },
    { attr: 'dodge', mode: 'add', value: 36 },
    { attr: 'maxHp', mode: 'add', value: 240 },
  ]);
});
