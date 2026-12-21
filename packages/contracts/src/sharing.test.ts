import { describe, expect, it } from 'vitest';
import {
  serializeShareContent,
  ShareContentSchema,
  ShareSelectionSchema,
  type ShareContent,
  type ShareSnapshot,
} from './sharing.js';

const portrait = {
  template: 'cultivator_portrait_v1',
  display: {
    name: '云岫',
    realm: '筑基',
    realmStage: '中期',
    avatar: { type: 'default', gender: '女' },
    cultivationDays: 2,
  },
} as const satisfies ShareContent;
const beast = {
  template: 'beast_aptitude_v1',
  display: {
    speciesId: 'fox',
    speciesName: '狐',
    name: '踏雪',
    ownerName: '听雪',
    isMutant: false,
    level: 7,
    growth: '1.200',
    aptitudes: { attack: 1, defense: 2, health: 3, mana: 4, speed: 5 },
    skills: [
      { id: 'a', name: '甲' },
      { id: 'b', name: '乙' },
    ],
  },
} satisfies ShareContent;

describe('公开快照内容去重', () => {
  it('忽略创建时间、对象键顺序和未填写的可选字段', () => {
    const { name, realmStage, realm, avatar, cultivationDays } =
      portrait.display;
    const saved: ShareSnapshot = {
      schemaVersion: 1,
      createdAt: '2026-12-21T00:00:00.000Z',
      template: portrait.template,
      display: {
        avatar: { gender: avatar.gender, type: avatar.type },
        realmStage,
        realm,
        name,
        cultivationDays,
        title: undefined,
      },
    };
    expect(serializeShareContent(saved)).toBe(serializeShareContent(portrait));
  });
  it('灵兽图鉴须有主人道号，客户端不能指定或隐藏主人', () => {
    const selection = {
      template: beast.template,
      beastId: '00000000-0000-4000-8000-000000000001',
    };
    expect(ShareSelectionSchema.safeParse(selection).success).toBe(true);
    expect(
      ShareSelectionSchema.safeParse({ ...selection, ownerName: '旁人' })
        .success,
    ).toBe(false);
    expect(
      ShareSelectionSchema.safeParse({
        ...selection,
        options: { includeOwner: false },
      }).success,
    ).toBe(false);
    expect(
      ShareContentSchema.safeParse({
        ...beast,
        display: { ...beast.display, ownerName: undefined },
      }).success,
    ).toBe(false);
  });
  it('入道天数、名号、灵根和主人道号改变内容', () => {
    const current = serializeShareContent(portrait);
    expect(
      serializeShareContent({
        ...portrait,
        display: { ...portrait.display, cultivationDays: 3 },
      }),
    ).not.toBe(current);
    expect(
      serializeShareContent({
        ...portrait,
        display: {
          ...portrait.display,
          title: '踏雪',
        },
      }),
    ).not.toBe(current);
    expect(
      serializeShareContent({
        ...portrait,
        display: { ...portrait.display, roots: ['火'] },
      }),
    ).not.toBe(current);
    expect(
      serializeShareContent({
        ...beast,
        display: { ...beast.display, ownerName: '云岫' },
      }),
    ).not.toBe(serializeShareContent(beast));
  });
  it('保留三位成长和技能顺序，拒绝夹带个体身份', () => {
    const content = serializeShareContent(beast);
    expect(content).toContain('"growth":"1.200"');
    expect(
      serializeShareContent({
        ...beast,
        display: {
          ...beast.display,
          skills: [...beast.display.skills].reverse(),
        },
      }),
    ).not.toBe(content);
    const display = { ...beast.display, ownerCultivatorId: 'private' };
    expect(() => serializeShareContent({ ...beast, display })).toThrow();
  });
});
