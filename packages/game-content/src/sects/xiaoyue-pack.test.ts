import { expect, it } from 'vitest';
import { XIAOYUE_COMBAT } from './xiaoyue-pack.js';
import { XIAOYUE_PATHS } from './xiaoyue-path-pack.js';

it('四个需要兽形的主动共用补形招式，绝技可单独施放', () => {
  const fallback = { skillId: 'xiaoyue.skill.transform', kind: 'xiaoyue.status.transform' };
  for (const id of ['lion_strike', 'eagle_strike', 'elephant_seal', 'chain_strike']) {
    expect(XIAOYUE_COMBAT.skill('xiaoyue.skill.' + id).definition.fallbackWithoutStatus).toEqual(fallback);
  }
  expect(XIAOYUE_COMBAT.skill('xiaoyue.skill.rage_eagle').definition.fallbackWithoutStatus).toBeUndefined();
  expect(XIAOYUE_PATHS.flatMap(path => path.nodes).filter(node => node.layer === 7 && !node.automatic)).toHaveLength(2);
});
