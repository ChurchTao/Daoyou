import { HUNT_BOSSES } from '@daoyou/game-content/hunts';
import { type HuntTeam, HuntEventIdSchema } from '@daoyou/game-domain/hunts';
import { describe, expect, it } from 'vitest';
import {
  HUNT_CYCLE_MS,
  huntEventById,
  huntEventsAt,
  huntIsOpen,
} from './config.js';
import { huntStartError } from './rules.js';
const now = HUNT_CYCLE_MS * 100 + 10;
function team(count: number, assisting = false): HuntTeam {
  return {
    id: 'a',
    event: huntEventsAt(now)[0],
    leaderId: 'c0',
    minRealm: '金丹',
    maxRealm: '元婴',
    status: 'assembling',
    revision: 0,
    members: Array.from({ length: count }, (_, i) => ({
      userId: `u${i}`,
      cultivatorId: `c${i}`,
      name: `道友${i}`,
      realm: '金丹',
      ready: true,
      assisting,
    })),
  };
}
describe('世界讨伐准入与刷新', () => {
  it('北京时间每天10点刷新，同轮奖励身份保持不变，到点全部替换', () => {
    expect(HUNT_CYCLE_MS).toBe(24 * 60 * 60 * 1000);
    for (const day of [
      '2026-09-30',
      '2026-10-01',
      '2026-12-31',
      '2027-01-01',
    ]) {
      const start = Date.parse(`${day}T10:00:00+08:00`);
      const events = huntEventsAt(start);
      expect(huntEventsAt(start + HUNT_CYCLE_MS - 1)).toEqual(events);
      for (const hours of [2, 8, 14, 20]) {
        expect(huntEventsAt(start + hours * 60 * 60 * 1000)).toEqual(events);
      }
      const previous = huntEventsAt(start - 1);
      const next = huntEventsAt(start + HUNT_CYCLE_MS);
      for (const [index, event] of events.entries()) {
        expect(event.id).toMatch(/^hunt-v4-/);
        expect(HuntEventIdSchema.safeParse(event.id).success).toBe(true);
        expect(huntEventById(event.id)).toEqual(event);
        expect(event.startsAt).toBe(start);
        expect(event.expiresAt).toBe(start + HUNT_CYCLE_MS);
        expect(huntIsOpen(event, event.expiresAt)).toBe(false);
        expect(previous[index].expiresAt).toBe(start);
        expect(previous[index].id).not.toBe(event.id);
        expect(next[index].id).not.toBe(event.id);
      }
    }
  });
  it('已发布的 v1/v2 事件仍使用两小时周期和原目标，不延长旧领奖窗口', () => {
    const cycle = 248718;
    const start = cycle * 2 * 60 * 60 * 1000;
    for (const version of [1, 2]) {
      const bosses =
        version === 1
          ? ['heretic', 'demon', 'beast']
          : Object.keys(HUNT_BOSSES);
      for (let index = 0; index < 7; index++) {
        const id = `hunt-v${version}-${cycle}-${index}`;
        expect(HuntEventIdSchema.safeParse(id).success).toBe(true);
        const event = huntEventById(id)!;
        expect(event.startsAt).toBe(start);
        expect(event.expiresAt).toBe(start + 2 * 60 * 60 * 1000);
        expect(event.bossId).toBe(bosses[(cycle + index) % bosses.length]);
        expect(huntIsOpen(event, event.expiresAt)).toBe(false);
      }
    }
  });
  it('已发布的 v3 事件保留六小时周期、原目标和领奖身份', () => {
    const duration = 6 * 60 * 60 * 1000;
    const offset = 8 * 60 * 60 * 1000;
    const bosses = Object.keys(HUNT_BOSSES);
    for (const hour of ['00', '06', '12', '18']) {
      const start = Date.parse(`2026-09-30T${hour}:00:00+08:00`);
      const cycle = (start + offset) / duration;
      for (let index = 0; index < 7; index++) {
        const id = `hunt-v3-${cycle}-${index}`;
        expect(HuntEventIdSchema.safeParse(id).success).toBe(true);
        const event = huntEventById(id)!;
        expect(event.id).toBe(id);
        expect(event.startsAt).toBe(start);
        expect(event.expiresAt).toBe(start + duration);
        expect(event.bossId).toBe(bosses[(cycle + index) % bosses.length]);
        expect(huntIsOpen(event, event.expiresAt)).toBe(false);
      }
    }
  });
  it('拒绝单人、超员、非队长、同账号分身与过期事件', () => {
    expect(huntStartError(team(1), 'c0', now)).toMatch('2～4');
    expect(huntStartError(team(5), 'c0', now)).toMatch('2～4');
    expect(huntStartError(team(2), 'c1', now)).toMatch('队长');
    const t = team(2);
    t.members[1].userId = 'u0';
    expect(huntStartError(t, 'c0', now)).toMatch('同一账号');
    expect(huntStartError(team(2), 'c0', team(2).event!.expiresAt)).toMatch(
      '平息',
    );
    const loose = team(2);
    loose.event = null;
    expect(huntStartError(loose, 'c0', now)).toMatch('选定');
  });
});
