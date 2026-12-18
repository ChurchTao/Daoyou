import { describe, expect, it } from 'vitest';
import { growthReport, shiftDate, type GrowthRow } from './adminGrowth';

const today = '2026-01-31';
const row = (
  ago: number,
  metric: string,
  total = 1,
  channel = 'direct',
): GrowthRow => ({ day: shiftDate(today, -ago), metric, total, channel });
const history = Array.from({ length: 30 }, (_, i) => row(i, 'active_gap_1'));
const report = (extra: GrowthRow[]) =>
  growthReport([...history, ...extra], today, 30, '2025-12-31');

describe('增长统计', () => {
  it('滚动窗口内只数第一次活跃，包含跨年和恰好位于窗口边界的账号', () => {
    const data = report([
      row(4, 'active_gap_2'),
      row(4, 'active_gap_3'),
      row(29, 'active_gap_30', 3),
    ]);
    expect(data.wau).toBe(2);
    expect(data.mau).toBe(4);
    expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31');
  });
  it('留存按已成熟队列人数加权，观察日未结束与真实零留存不同', () => {
    const data = report([
      row(8, 'activated', 10),
      row(8, 'activated_d7', 3),
      row(9, 'activated', 2),
      row(7, 'activated', 7),
      row(7, 'activated_d7', 2),
    ]);
    expect(data.retention.activated[2]).toEqual({ base: 12, hits: 3 });
    expect(data.byDay[7].activated.values[2]).toBeNull();
    expect(data.byDay[9].activated.values[2]).toBe(0);
    expect(data.retention.activated[4]).toBeNull();
  });
  it('近七天趋势仍提供最近两个完成 D7 观察的周一至周日', () => {
    const data = growthReport(
      [...history, row(19, 'activated', 5), row(19, 'activated_d7', 2)],
      today,
      7,
      '2025-12-31',
    );
    expect(data.featuredWeeks.map((w) => w.start)).toEqual([
      '2026-01-12',
      '2026-01-05',
    ]);
    expect(data.featuredWeeks[0].activated.values[2]).toBe(2);
    expect(data.weekly).toEqual([]);
  });
  it('渠道转化用同批注册后 24 小时内激活数，独立于激活发生日', () => {
    const data = report([
      row(2, 'registered', 4, 'github'),
      row(2, 'registered_activated_24h', 1, 'github'),
      row(0, 'activated', 6, 'github'),
      row(1, 'registered', 1, 'unknown'),
    ]);
    expect(data.channels[0].activation).toEqual({ hits: 1, base: 4 });
    expect(data.channels[1].activation).toBeNull();
    expect(data.conversions[1]).toEqual({ hits: 1, base: 4 });
  });
  it('排除首个不完整日和采集空档，不把空白日期插值为零', () => {
    const data = growthReport(
      [row(3, 'activated'), row(2, 'activated'), row(0, 'registered')],
      today,
      7,
      shiftDate(today, -3),
    );
    expect(data.retention.activated[0]).toBeNull();
    expect(data.daily[5].values).toBeNull();
    expect(data.wau).toBeNull();
    expect(data.weekly).toEqual([]);
  });
  it('周一至周日完整队列及首周恰好活跃天数', () => {
    const data = report([
      row(19, 'activated', 4),
      row(19, 'activated_d7', 2),
      row(19, 'week1_at_least_1', 4),
      row(19, 'week1_at_least_2', 2),
      row(0, 'week1_at_least_1', 6),
    ]);
    expect(data.distribution).toEqual([2, 2, 0, 0, 0, 0, 0]);
    expect(
      data.weekly.find((w) => w.start === '2026-01-12')?.activated,
    ).toEqual({ base: 4, values: [0, 0, 2, null, null] });
  });
});
