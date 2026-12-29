import { describe, expect, it } from 'vitest';
import {
  publishedTowerEncounter,
  publishTowerWeek,
  validatePublishedTowerWeek,
} from './published.js';
import { getTowerSeasonMeta } from './season.js';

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

it('蜃雾只绑定有助战战局的唯一主敌，已发布的行动计划与无助战遭遇不变', () => {
  const pack = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
  const before = structuredClone(pack);
  for (const { floor, enemies } of pack.floors) {
    const solo = publishedTowerEncounter(pack, '金丹', floor);
    const party = publishedTowerEncounter(pack, '金丹', floor, 3);
    expect(party.plans).toEqual(solo.plans);
    expect(solo.skills.some((s) => s.id === 'tower.mist-aura')).toBe(false);
    const owners = party.units.filter((u) =>
      u.passives?.includes('tower.mist-aura'),
    );
    expect(owners.map((u) => u.slot)).toEqual([
      enemies.findIndex((e) => e.role === 'leader'),
    ]);
    expect(
      party.unitAppearances[owners[0].id!].enemyHints?.actions[0],
    ).toContain('蜃雾');
  }
  expect(pack).toEqual(before);
});

it('楼主蜃雾按实际助战人数及原周阵确定，编译结果之间相互隔离', () => {
  const pack = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
  const next = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-30')), [
    pack,
  ]);
  const mist = (week: typeof pack, count: number) =>
    publishedTowerEncounter(week, '金丹', 20, count).skills.find(
      (s) => s.id === 'tower.mist-aura',
    )!;
  expect(mist(pack, 0)).toBeUndefined();
  for (const count of [1, 2])
    expect(mist(pack, count).description).toContain('第10回合');
  expect(mist(pack, 3).description).toContain('第8回合');
  expect(mist(next, 3).description).toContain('第9回合');
  expect(mist(pack, 3)).not.toBe(mist(pack, 3));
});
