import { describe, expect, it } from 'vitest';
import { getTowerSeasonMeta } from './season.js';
import {
  publishedTowerEncounter,
  publishTowerWeek,
  validatePublishedTowerWeek,
} from './published.js';

describe('完整遭遇与冻结周配置', () => {
  it('缺失历史周和跨年仍生成完整且确定的周配置', () => {
    const earlier = publishTowerWeek(
      getTowerSeasonMeta(new Date('2026-12-13')),
    );
    const later = publishTowerWeek(getTowerSeasonMeta(new Date('2027-01-04')), [
      earlier,
    ]);
    expect(later).toEqual(publishTowerWeek(later.season, [earlier]));
    expect(later.floors).toHaveLength(20);
    expect(() => validatePublishedTowerWeek(later)).not.toThrow();
    expect(publishTowerWeek(later.season).floors).toHaveLength(20);
  });
});

it('拒绝缺层和未知版本，编译结果修改不会污染周配置', () => {
  const pack = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-19')));
  expect(() =>
    validatePublishedTowerWeek({ ...pack, contentVersion: 'unknown' }),
  ).toThrow();
  expect(() =>
    validatePublishedTowerWeek({ ...pack, floors: pack.floors.slice(1) }),
  ).toThrow();
  const first = publishedTowerEncounter(pack, '金丹', 1);
  const original = structuredClone(first);
  first.units[0].attrs.maxHp = 1;
  first.skills.length = 0;
  expect(publishedTowerEncounter(pack, '金丹', 1)).toEqual(original);
  expect(() => publishedTowerEncounter(pack, '筑基', 1)).toThrow();
  expect(() => publishedTowerEncounter(pack, '金丹', 21)).toThrow();
});
