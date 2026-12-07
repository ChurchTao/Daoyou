import { describe, expect, it } from 'vitest';
import { BeastNameSchema, BeastRenameSchema } from './combatV6Beasts.js';

describe('灵兽改名', () => {
  it('accepts names of at most seven Unicode code points', () => {
    for (const name of [
      '雷',
      '一二三四五六七',
      'abcdefg',
      '𠮷𠮷𠮷𠮷𠮷𠮷𠮷',
      '小雷😀',
      '**',
    ]) {
      expect(BeastNameSchema.parse(name)).toBe(name);
    }
  });
  it('rejects names that exceed the limit or contain invisible characters', () => {
    for (const name of [
      '',
      '   ',
      '一二三四五六七八',
      'abcdefgh',
      '小 雷',
      '小\n雷',
      '小\t雷',
      '小\u200b雷',
      '小\u200d雷',
      '小\u2060雷',
      '小\u202e雷',
      '小\u0000雷',
      '\u3164',
    ]) {
      expect(BeastNameSchema.safeParse(name).success).toBe(false);
    }
  });
  it('请求要求灵兽ID与非负修订号，禁止传入归属', () => {
    const request = {
      beastId: '00000000-0000-4000-8000-000000000001',
      expectedRevision: 0,
      name: '小雷',
    };
    expect(BeastRenameSchema.parse(request)).toEqual(request);
    expect(
      BeastRenameSchema.safeParse({ ...request, expectedRevision: -1 }).success,
    ).toBe(false);
    expect(
      BeastRenameSchema.safeParse({ ...request, beastId: 'bad' }).success,
    ).toBe(false);
    expect(
      BeastRenameSchema.safeParse({
        ...request,
        ownerCultivatorId: request.beastId,
      }).success,
    ).toBe(false);
  });
});
