import {
  BACKGROUND_COMMAND_DEFINITIONS,
  BACKGROUND_COMMAND_TYPES,
  parseBackgroundCommandEnvelope,
} from './backgroundCommands.js';
import { shopRefreshSlot, type ShopPeriod } from './shopAnalytics.js';

describe('background command contracts', () => {
  it('keeps command definitions and delivery envelopes aligned', () => {
    for (const type of BACKGROUND_COMMAND_TYPES) {
      const definition = BACKGROUND_COMMAND_DEFINITIONS[type];
      const command = parseBackgroundCommandEnvelope({
        id: '11111111-1111-4111-8111-111111111111',
        type,
        version: definition.version,
        subject: definition.subject,
        requestedAt: '2026-08-03T08:01:00.000Z',
        scheduleBucketStartedAt: '2026-08-03T08:00:00.000Z',
        deduplicationKey: `${type}:2026-08-03T08:00:00.000Z`,
      });

      expect(command).toMatchObject({ type, subject: definition.subject });
    }
  });

  it('rejects a command sent to another subject', () => {
    expect(() =>
      parseBackgroundCommandEnvelope({
        id: '11111111-1111-4111-8111-111111111111',
        type: 'auction.expire',
        version: 1,
        subject: 'daoyou.command.cron.wrong.v1',
        requestedAt: '2026-08-03T08:01:00.000Z',
        scheduleBucketStartedAt: '2026-08-03T08:00:00.000Z',
        deduplicationKey: 'auction.expire:2026-08-03T08:00:00.000Z',
      }),
    ).toThrow('后台命令定义不匹配');
  });
});

describe('shop analytics refresh windows (Beijing)', () => {
  const at = (time: string) => new Date(`2026-12-18T${time}+08:00`);
  it('keeps the hourly snapshot stable across daily refreshes', () => {
    for (const period of ['today', 'this_week'] as const) {
      expect(shopRefreshSlot(period, at('00:02:59'))).toBeNull();
      expect(shopRefreshSlot(period, at('00:03:00'))).toBe(
        at('00:03:00').getTime(),
      );
      expect(shopRefreshSlot(period, at('01:47:00'))).toBe(
        at('01:03:00').getTime(),
      );
    }
  });

  it('opens one daily window at a time and keeps distinct NATS buckets', () => {
    const bucket =
      BACKGROUND_COMMAND_DEFINITIONS['shop.analytics'].scheduleBucketMs;
    const slots = new Set([Math.floor(at('01:03:00').getTime() / bucket)]);
    const daily: ShopPeriod[] = [
      'yesterday',
      'last_week',
      'last_7_days',
      'last_30_days',
      'last_90_days',
    ];
    daily.forEach((period, i) => {
      const start = at(`01:${i}7:00`);
      expect(shopRefreshSlot(period, new Date(start.getTime() - 1))).toBeNull();
      expect(shopRefreshSlot(period, start)).toBe(start.getTime());
      expect(shopRefreshSlot(period, at('23:59:59'))).toBe(start.getTime());
      expect(shopRefreshSlot(period, at('00:03:00'))).toBeNull();
      slots.add(Math.floor(start.getTime() / bucket));
    });
    expect(slots.size).toBe(6);
  });
});
