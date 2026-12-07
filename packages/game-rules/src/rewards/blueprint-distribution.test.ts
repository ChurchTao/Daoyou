import { describe, expect, it } from 'vitest';
import { REALM_VALUES } from '@daoyou/constants/realms';
import { blueprintRealmWeights } from './blueprint-distribution.js';

const weightsOf = (
  realm: (typeof REALM_VALUES)[number],
  profile: 'yield' | 'lower' | 'near' | 'dungeon',
) =>
  Object.fromEntries(
    blueprintRealmWeights(realm, profile).map((row) => [row.realm, row.weight]),
  );

describe('图纸境界权重', () => {
  it('历练按低一境、本境、高一境 4:4:2，炼气把缺失的低境并进本境', () => {
    expect(weightsOf('炼气', 'yield')).toEqual({ 炼气: 8, 筑基: 2 });
    expect(weightsOf('筑基', 'yield')).toEqual({ 炼气: 4, 筑基: 4, 金丹: 2 });
    expect(weightsOf('金丹', 'yield')).toEqual({ 筑基: 4, 金丹: 4, 元婴: 2 });
    expect(weightsOf('炼虚', 'yield')).toEqual({ 化神: 4, 炼虚: 4, 合体: 2 });
  });

  it('蜃楼主图纸覆盖低三境到本境，越近权重越低', () => {
    expect(weightsOf('炼气', 'lower')).toEqual({ 炼气: 1 });
    expect(weightsOf('筑基', 'lower')).toEqual({ 炼气: 2, 筑基: 1 });
    expect(weightsOf('元婴', 'lower')).toEqual({
      炼气: 8,
      筑基: 4,
      金丹: 2,
      元婴: 1,
    });
    expect(weightsOf('渡劫', 'lower')).toEqual({
      炼虚: 8,
      合体: 4,
      大乘: 2,
      渡劫: 1,
    });
  });
});
