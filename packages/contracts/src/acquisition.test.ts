import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTION_WINDOW,
  firstTouch,
  parseAcquisition,
} from './acquisition';

const now = 1_800_000_000_000;
const initial = { source: 'github', landing: 'game_cn', touchedAt: now - 1000 };
const stored = JSON.stringify(initial);
const link = (params: string) => new URL(`https://play.idaoyou.cn/?${params}`);

describe('账号首次来源', () => {
  it('保留早于游戏访问的官网首触时间，不转发任意参数', () => {
    const url = link(
      `utm_source=QQ&dy_site=web_cn&dy_ts=${now - 2000}&token=secret&utm_content=a@b`,
    );
    expect(firstTouch(stored, url, '', now)).toEqual({
      source: 'qq',
      landing: 'web_cn',
      touchedAt: now - 2000,
    });
  });

  it('新推广、直接访问与刷新不覆盖有效来源', () => {
    for (const query of [
      '',
      'utm_source=other',
      `utm_source=direct&dy_site=web_cn&dy_ts=${now - 2000}`,
    ]) {
      expect(firstTouch(stored, link(query), '', now)).toEqual(initial);
    }
  });

  it('满 30 天不再续期，只记录已知来源，不保留原始 URL', () => {
    expect(
      firstTouch(
        stored,
        link(''),
        'https://www.google.com/search?q=private',
        initial.touchedAt + ATTRIBUTION_WINDOW,
      ),
    ).toMatchObject({ source: 'google', medium: 'organic' });
    expect(
      firstTouch(null, link(''), 'https://private.example/path', now),
    ).toEqual({ source: 'direct', landing: 'game_cn', touchedAt: now });
  });

  it('丢弃异常或过期的请求标签，禁止注入账号字段', () => {
    for (const value of [
      '{',
      'null',
      'x'.repeat(513),
      JSON.stringify({ ...initial, source: 'x'.repeat(65) }),
      JSON.stringify({ ...initial, touchedAt: now + 300001 }),
      JSON.stringify({ ...initial, touchedAt: now - ATTRIBUTION_WINDOW }),
    ]) {
      expect(parseAcquisition(value, now)).toBeUndefined();
    }
    expect(
      parseAcquisition(JSON.stringify({ ...initial, userId: 'fake' }), now),
    ).toEqual(initial);
  });
});
