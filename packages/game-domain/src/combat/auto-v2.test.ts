import { describe, expect, it } from 'vitest';
import {
  AutoBookV2Schema,
  AutoRuleV2Schema,
  AutoShareSchema,
  importAutoPlan,
  snapshotAutoPlan,
} from './auto-v2.js';

const scope = { relation: 'enemy', kind: 'pet', life: 'standing' };
const target = {
  scope,
  where: [],
  order: [{ key: 'hpRatio', direction: 'asc' }],
};
const attack = {
  id: 'clear',
  enabled: true,
  when: { always: true },
  action: { type: 'attack' },
  target,
};
const policy = {
  mode: 'custom',
  rules: [attack],
  fallback: { type: 'defend' },
  permissions: {},
};
const plan = {
  name: '清宠',
  character: { ...policy },
  beasts: { common: { ...policy }, byInstance: { wolf: policy } },
};
const book = {
  version: 2,
  revision: 0,
  activeSlot: 0,
  slots: [plan, null, null],
};
const round = { type: 'round', test: { op: 'eq', value: 1 } };
const group = { all: [round] };
const parse = (when: unknown) =>
  AutoRuleV2Schema.safeParse({ ...attack, when }).success;

describe('自动战术 V2 严格协议', () => {
  it('分享快照只带通用策略，导入保留目标槽的独立灵兽配置', () => {
    const source = AutoBookV2Schema.parse(book).slots[0]!;
    const snapshot = snapshotAutoPlan('sect', 'path', source);
    source.character.rules.pop();
    expect(snapshot.character.rules).toHaveLength(1);
    expect(JSON.stringify(snapshot)).not.toContain('wolf');
    expect(
      AutoShareSchema.safeParse({ ...snapshot, byInstance: {} }).success,
    ).toBe(false);
    expect(AutoShareSchema.safeParse({ ...snapshot, version: 2 }).success).toBe(
      false,
    );
    expect(importAutoPlan(snapshot, null).beasts.byInstance).toEqual({});
    const target = {
      ...source,
      beasts: { ...source.beasts, byInstance: { fox: source.beasts.common } },
    };
    const draft = importAutoPlan(snapshot, target);
    expect(draft.beasts.byInstance).toEqual(target.beasts.byInstance);
    draft.beasts.byInstance.fox.rules.pop();
    expect(target.beasts.byInstance.fox.rules).toHaveLength(1);
  });
  it('三槽整套读写，拒绝空生效槽和未知字段', () => {
    expect(AutoBookV2Schema.parse(book)).toEqual(book);
    for (const patch of [
      { activeSlot: 1 },
      { slots: [null] },
      { revision: -1 },
      { version: 1 },
      { ownerId: 'x' },
    ])
      expect(AutoBookV2Schema.safeParse({ ...book, ...patch }).success).toBe(
        false,
      );
  });
  it.each([
    ['character', 20],
    ['common', 10],
    ['wolf', 10],
  ] as const)('%s 的条数上限和 ID 唯一性', (key, limit) => {
    const input = structuredClone(book);
    const saved = input.slots[0]!;
    const actor =
      key === 'character'
        ? saved.character
        : key === 'common'
          ? saved.beasts.common
          : saved.beasts.byInstance.wolf;
    actor.rules = Array.from({ length: limit }, (_, i) => ({
      ...attack,
      id: String(i),
    }));
    expect(AutoBookV2Schema.safeParse(input).success).toBe(true);
    actor.rules.push(attack);
    expect(AutoBookV2Schema.safeParse(input).success).toBe(false);
    actor.rules[0] = actor.rules.pop()!;
    actor.rules[1] = actor.rules[0];
    expect(AutoBookV2Schema.safeParse(input).success).toBe(false);
  });
  it('禁止空组、过深逻辑、错误周期、逆序区间', () => {
    expect(parse({ any: Array(3).fill({ all: Array(5).fill(round) }) })).toBe(
      true,
    );
    for (const any of [
      [],
      [{ all: [] }],
      Array(4).fill(group),
      [{ all: Array(6).fill(round) }],
      [{ all: [{ type: 'period', start: 1, every: 0 }] }],
      [{ all: [{ type: 'round', test: { op: 'between', min: 4, max: 3 } }] }],
    ])
      expect(parse({ any })).toBe(false);
  });
  it('同一目标的比例条件保留小数区间和闭区间端点', () => {
    const valid = (op: string, value: number, upper: string, limit: number) =>
      AutoRuleV2Schema.safeParse({
        ...attack,
        target: {
          ...target,
          where: [
            { type: 'hpRatio', test: { op, value } },
            { type: 'hpRatio', test: { op: upper, value: limit } },
          ],
        },
      }).success;
    expect(valid('gte', 30, 'lte', 30)).toBe(true);
    expect(valid('gt', 30, 'lt', 31)).toBe(true);
    expect(valid('gt', 30, 'lte', 30)).toBe(false);
    expect(valid('gte', 40, 'lt', 20)).toBe(false);
  });
  it('校验目标条件、百分比、排序和无目标行动', () => {
    const status = {
      type: 'status',
      status: { by: 'category', category: 'seal' },
      present: false,
      stacks: { op: 'gte', value: 1 },
    };
    for (const patch of [
      { where: [status] },
      { where: [{ type: 'mpRatio', test: { op: 'lt', value: 101 } }] },
      { order: [...target.order, ...target.order] },
      { where: Array(6).fill({ type: 'hp', test: { op: 'gte', value: 0 } }) },
    ])
      expect(
        AutoRuleV2Schema.safeParse({
          ...attack,
          target: { ...target, ...patch },
        }).success,
      ).toBe(false);
    for (const type of ['summonNext', 'defend'])
      expect(
        AutoRuleV2Schema.safeParse({ ...attack, action: { type } }).success,
      ).toBe(false);
  });
});
