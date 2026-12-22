import {
  ASSISTANT_PACK,
  loadAssistantPack,
} from '@daoyou/game-content/combat/assistants';
import {
  ASSISTANT_ROLES,
  emptyAssistantBook,
} from '@daoyou/game-domain/assistants';
import { describe, expect, it } from 'vitest';
import {
  recommendAssistants,
  resolveAssistantSlots,
} from './assistant-recommend.js';
import {
  assistantAccess,
  assistantWeek,
  reviseAssistantBook,
  validateAssistantSlots,
  weeklyAssistants,
} from './assistants.js';
import { projectAssistant } from './combat/assistants.js';

describe('道友录', () => {
  it('换周先保留合法席位，失效席位只临时补同职责，缺人留空', () => {
    const catalog = ASSISTANT_PACK.characters.map((c) => ({
      ...c,
      available: ['assistant.qingfeng', 'assistant.xunshan'].includes(c.id),
      owned: false,
    }));
    const slots = emptyAssistantBook().presets[0].slots;
    slots[0] = 'assistant.chiyue';
    slots[2] = 'assistant.qingfeng';
    expect(resolveAssistantSlots(slots, catalog)).toEqual([
      'assistant.xunshan',
      null,
      'assistant.qingfeng',
    ]);
    expect(slots[0]).toBe('assistant.chiyue');
    expect(
      resolveAssistantSlots(
        ['assistant.jiyun', 'assistant.chiyue', 'assistant.yanlie'],
        catalog,
      ),
    ).toEqual([null, 'assistant.qingfeng', 'assistant.xunshan']);
  });
  it('跨周按新名单补位，已结识者继续出战，原预设和上一场选人不变', () => {
    const last = weeklyAssistants('2026-12-28', []);
    const free = weeklyAssistants('2027-01-04', last);
    const [owned, expired] = last.filter((id) => !free.includes(id));
    const slots = emptyAssistantBook().presets[0].slots;
    slots[0] = owned;
    slots[2] = expired;
    const catalog = (ids: string[]) =>
      ASSISTANT_PACK.characters.map((c) => ({
        ...c,
        ...assistantAccess(c, ids, [owned]),
      }));
    const before = resolveAssistantSlots(slots, catalog(last));
    const after = resolveAssistantSlots(slots, catalog(free));
    expect(before).toEqual([owned, null, expired]);
    expect(slots).toEqual(before);
    expect(after.slice(0, 2)).toEqual([owned, null]);
    expect(free).toContain(after[2]);
    const role = (id: string | null) =>
      ASSISTANT_PACK.characters.find((c) => c.id === id)?.role;
    expect(role(after[2])).toBe(role(expired));
    expect(validateAssistantSlots(after, free, [owned])).toBeUndefined();
  });
  it('北京时间周一零点立即切换，包括跨年', () => {
    expect(assistantWeek(new Date('2027-01-03T15:59:59.999Z'))).toEqual({
      week: '2026-12-28',
      expiresAt: '2027-01-03T16:00:00.000Z',
    });
    expect(assistantWeek(new Date('2027-01-03T16:00:00Z')).week).toBe(
      '2027-01-04',
    );
  });
  it('首发池逐周覆盖六职责、三输出和低境点杀、群攻、治疗及复活', () => {
    const skills = new Map(
      ASSISTANT_PACK.characters.map((c) => [
        c.id,
        projectAssistant(5, c.id).unit.skills!,
      ]),
    );
    const seen = new Set<string>();
    let prev: string[] = [];
    for (let i = 0; i < 52; i++) {
      const key = assistantWeek(new Date(Date.UTC(2026, 0, 5 + i * 7))).week;
      const ids = weeklyAssistants(key, prev);
      ids.forEach((id) => seen.add(id));
      expect(ids).toEqual(weeklyAssistants(key, prev));
      const roster = ASSISTANT_PACK.characters.filter((c) =>
        ids.includes(c.id),
      );
      expect(new Set(roster.map((c) => c.personId)).size).toBe(8);
      expect(new Set(roster.map((c) => c.role))).toEqual(
        new Set(ASSISTANT_ROLES),
      );
      expect(
        roster.filter((c) => ['physical', 'magical'].includes(c.role)).length,
      ).toBeGreaterThanOrEqual(3);
      const available = roster.map((c) => ({
        ...c,
        available: true,
        owned: false,
      }));
      for (const sect of ['daleiyin', 'bailu', 'lingxiao']) {
        const [a, b, c] = recommendAssistants(available, sect);
        expect(
          validateAssistantSlots([a.id, b.id, c.id], ids, []),
        ).toBeUndefined();
      }
      expect(ids.some((id) => !prev.includes(id))).toBe(true);
      prev = ids;
    }
    const active = ASSISTANT_PACK.characters.filter(
      (c) => c.status === 'active',
    );
    expect(seen.size).toBe(active.length);
    // 每个职责逐人检查，覆盖所有合法轮换和保底组合。
    const capabilities = {
      physical: [
        'lingxiao.skill.triple',
        'xiaoyue.skill.lion_strike',
        'guanghan.skill.blade',
      ],
      magical: [
        'jiujie.skill.thunder_prison',
        'wuxiang.skill.pierce',
        'tianyan.skill.fire',
      ],
      healer: ['daleiyin.skill.rain_heal', 'daleiyin.skill.relight'],
    };
    for (const c of active) {
      const learned = skills.get(c.id)!;
      if (c.role === 'healer')
        expect(learned, c.id).toEqual(
          expect.arrayContaining(capabilities.healer),
        );
      if (c.role === 'physical' || c.role === 'magical')
        expect(
          capabilities[c.role].some((id) => learned.includes(id)),
          c.id,
        ).toBe(true);
    }
  });
  it('拒绝无法覆盖职责或重复人物的保底池', () => {
    const pack = structuredClone(ASSISTANT_PACK);
    pack.weekly.fallback[0] = pack.weekly.fallback[1];
    expect(() => loadAssistantPack(pack)).toThrow(/保底/);
  });
  it('已结识者下架仍可用，停用保留权益，未结识者周免过期不可用', () => {
    const c = ASSISTANT_PACK.characters[0];
    expect(
      assistantAccess({ ...c, status: 'unlisted' }, [], [c.id]),
    ).toMatchObject({ available: true, price: null });
    expect(
      assistantAccess({ ...c, status: 'disabled' }, [c.id], [c.id]),
    ).toMatchObject({ owned: true, available: false, price: null });
    const book = emptyAssistantBook();
    book.presets[1].slots[2] = c.id;
    const change = {
      expectedRevision: 0,
      index: 1,
      activate: true,
      preset: book.presets[1],
    };
    expect(reviseAssistantBook(book, change, [], []).error).toMatch(/到期/);
    const next = reviseAssistantBook(book, change, [c.id], []).book!;
    expect(next.active).toBe(1);
    expect(next.presets[1].slots).toEqual([null, null, c.id]);
    expect(reviseAssistantBook(next, change, [], [c.id]).error).toMatch(/变更/);
    expect(validateAssistantSlots([c.id, c.id, null], [], [c.id])).toMatch(
      /重复/,
    );
    expect(validateAssistantSlots([null, null, null], [], [])).toBeUndefined();
    expect(book.revision).toBe(0);
  });
});

it('推荐按宗门补位，跳过不可用者，优先已结识，同一人物只占一席', () => {
  const pool = ASSISTANT_PACK.characters.map((c) => ({
    ...c,
    available: c.id !== 'assistant.jiyun',
    owned: c.id === 'assistant.xunshan',
  }));
  const team = recommendAssistants(pool, 'daleiyin');
  expect(team.map((c) => c.role)).toEqual(['physical', 'magical', 'control']);
  expect(team.map((c) => c.id)).toEqual([
    'assistant.xunshan',
    'assistant.zhaolei',
    'assistant.yanzhi',
  ]);
  expect(recommendAssistants(pool, 'bailu').map((c) => c.role)).toEqual([
    'physical',
    'magical',
    'healer',
  ]);
  expect(recommendAssistants(pool, 'lingxiao')[0].role).toBe('healer');
  expect(
    recommendAssistants([team[0], { ...team[1], personId: team[0].personId }]),
  ).toHaveLength(1);
});
