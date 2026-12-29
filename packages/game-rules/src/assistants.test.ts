import {
  createUnit,
  effectTargetCount,
  isActiveAttackSkill,
  skillLevelOf,
} from '@daoyou/combat-core';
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
import {
  assistantAbilities,
  coversAssistantNeeds,
} from './combat/assistant-coverage.js';
import { projectAssistant } from './combat/assistants.js';
import { autoSkillV2 } from './combat/auto-v2-catalog.js';

describe('道友录', () => {
  it('换周先保留合法席位，失效席位只临时补同职责，缺人留空', () => {
    const catalog = ASSISTANT_PACK.characters.map((c) => ({
      ...c,
      available: ['assistant.sumuzhe', 'assistant.aliang'].includes(c.id),
      owned: false,
    }));
    const slots = emptyAssistantBook().presets[0].slots;
    slots[0] = 'assistant.xuanyuan_jingcheng';
    slots[2] = 'assistant.sumuzhe';
    expect(resolveAssistantSlots(slots, catalog)).toEqual([
      'assistant.aliang',
      null,
      'assistant.sumuzhe',
    ]);
    expect(slots[0]).toBe('assistant.xuanyuan_jingcheng');
    expect(
      resolveAssistantSlots(
        [
          'assistant.huolinger',
          'assistant.xuanyuan_jingcheng',
          'assistant.nvzhanshen',
        ],
        catalog,
      ),
    ).toEqual([null, 'assistant.sumuzhe', 'assistant.aliang']);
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
  it('周免在满足职责但缺少复活时回溯，保留上周未入选的治疗', () => {
    const previous = ASSISTANT_PACK.characters
      .filter((c) => ['yaoshi', 'yuanyao'].includes(c.personId))
      .map((c) => c.id);
    const current = weeklyAssistants('2026-12-28', previous);
    expect(current).toContain('assistant.xiaoyixian');
    expect(current.some((id) => previous.includes(id))).toBe(true);
    expect(current).toHaveLength(8);
  });
  it('首发池逐周覆盖六职责、三输出和四项低境能力', () => {
    const coverage = new Map(
      ASSISTANT_PACK.characters.map((c) => [
        c.id,
        assistantAbilities(projectAssistant, c.id),
      ]),
    );
    expect(coverage.get('assistant.xiaoyixian')).not.toContain('revive');
    expect(
      coversAssistantNeeds(
        coverage,
        ASSISTANT_PACK.weekly.fallback.map((id) => ({ id })),
      ),
    ).toBe(true);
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
      expect(coversAssistantNeeds(coverage, roster)).toBe(true);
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
  });
  it('按实际学会的技能效果和低境目标数验证点杀、群攻、治疗与复活', () => {
    for (const { id, role, status } of ASSISTANT_PACK.characters) {
      if (status !== 'active') continue;
      const { unit } = projectAssistant(5, id);
      const source = createUnit(unit, 0);
      const learned = (unit.skillOverrides ?? []).filter((skill) =>
        source.skills.includes(skill.id),
      );
      const attacks = learned.filter(
        (skill) =>
          skill.targeting.side === 'enemy' && isActiveAttackSkill(skill),
      );
      const count = (skill: (typeof learned)[number]) =>
        skill.targeting.mode === 'all' && skill.targeting.count === undefined
          ? Infinity
          : effectTargetCount(skill.targeting, {
              source,
              skillLevel: skillLevelOf(source, skill.id),
              targets: 1,
            });
      if (role === 'physical')
        expect(
          attacks.some(
            (skill) => skill.tags.includes('physical') && count(skill) === 1,
          ),
          id,
        ).toBe(true);
      if (role === 'magical')
        expect(
          attacks.some(
            (skill) => skill.tags.includes('spell') && count(skill) > 1,
          ),
          id,
        ).toBe(true);
      if (role === 'healer') {
        const allies = learned
          .map(autoSkillV2)
          .filter(
            (skill) =>
              skill.side === 'ally' &&
              (!skill.kinds || skill.kinds.includes('player')),
          );
        expect(
          allies.some((skill) => skill.heal && skill.standing),
          id,
        ).toBe(true);
        expect(
          allies.some((skill) => skill.revive && skill.downed),
          id,
        ).toBe(id !== 'assistant.xiaoyixian');
      }
    }
  });
  it('拒绝无法覆盖职责或重复人物的保底池', () => {
    const { formatVersion, revision, weekly, characters } = ASSISTANT_PACK;
    const pack = structuredClone({
      formatVersion,
      revision,
      weekly,
      characters,
    });
    pack.weekly.fallback[0] = pack.weekly.fallback[1];
    expect(() => loadAssistantPack(pack)).toThrow(/保底/);
  });
  it('已解锁的非周免可新上阵，不向客户端报价', () => {
    for (const c of ASSISTANT_PACK.characters) {
      expect(c.price).toBe(300);
      expect(assistantAccess(c, [], [c.id])).toEqual({
        owned: true,
        weekly: false,
        available: true,
      });
      const slots = emptyAssistantBook().presets[0].slots;
      slots[1] = c.id;
      expect(validateAssistantSlots(slots, [], [c.id])).toBeUndefined();
      expect(validateAssistantSlots(slots, [], [])).toMatch(/到期/);
    }
  });
  it('已结识者下架仍可用，停用保留权益，未结识者周免过期不可用', () => {
    const c = ASSISTANT_PACK.characters[0];
    expect(
      assistantAccess({ ...c, status: 'unlisted' }, [], [c.id]),
    ).toMatchObject({ available: true });
    expect(
      assistantAccess({ ...c, status: 'disabled' }, [c.id], [c.id]),
    ).toMatchObject({ owned: true, available: false });
    const book = emptyAssistantBook();
    const preset = structuredClone(book.presets[1]);
    preset.slots[2] = c.id;
    const change = {
      expectedRevision: 0,
      index: 1,
      preset,
    };
    expect(reviseAssistantBook(book, change, [], []).error).toMatch(/到期/);
    const next = reviseAssistantBook(book, change, [c.id], []).book!;
    expect(next.active).toBe(0);
    const enabled = reviseAssistantBook(
      next,
      { expectedRevision: 1, active: 1 },
      [],
      [],
    ).book!;
    expect(enabled.active).toBe(1);
    const disabled = reviseAssistantBook(
      enabled,
      { expectedRevision: 2, active: null },
      [],
      [],
    ).book!;
    expect(disabled.active).toBeNull();
    expect(disabled.presets).toEqual(next.presets);
    expect(
      reviseAssistantBook(disabled, { expectedRevision: 2, active: 0 }, [], [])
        .error,
    ).toMatch(/变更/);
    const renamed = reviseAssistantBook(
      disabled,
      { ...change, expectedRevision: 3, preset: { ...preset, name: '换周' } },
      [],
      [],
    ).book!;
    expect(renamed.active).toBeNull();
    expect(
      reviseAssistantBook(
        renamed,
        {
          index: 1,
          expectedRevision: 4,
          preset: { name: '换位', slots: [c.id, null, null] },
        },
        [],
        [],
      ).error,
    ).toMatch(/到期/);
    expect(renamed.presets[1].slots).toEqual(preset.slots);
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
    available: c.id !== 'assistant.huolinger',
    owned: c.id === 'assistant.aliang',
  }));
  const team = recommendAssistants(pool, 'daleiyin');
  expect(team.map((c) => c.role)).toEqual(['physical', 'magical', 'control']);
  expect(team.map((c) => c.id)).toEqual([
    'assistant.aliang',
    'assistant.xuangu',
    'assistant.sipopo',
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
