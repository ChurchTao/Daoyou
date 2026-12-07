import { describe, expect, it } from 'vitest';
import { ForgedEquipmentCopySchema } from '@daoyou/game-domain/equipment';

describe('forged equipment narrative', () => {
  it('rejects empty, oversized or unsafe generated copy and extra fields', () => {
    for (const name of [
      '',
      '剑',
      '长'.repeat(9),
      '<剑>',
      '照\n归剑',
      '照归剑\n',
      '照归剑\u202e',
    ]) {
      expect(
        ForgedEquipmentCopySchema.safeParse({
          name,
          desc: '霜纹映月，寄一念归心。',
        }).success,
      ).toBe(false);
    }
    for (const desc of [
      '',
      '<script>',
      '霜纹\n映月',
      '霜纹\u202e映月',
      '霜纹\u2028映月',
      '霜纹\u2029映月',
    ]) {
      expect(
        ForgedEquipmentCopySchema.safeParse({ name: '照归剑', desc }).success,
      ).toBe(false);
    }
    expect(
      ForgedEquipmentCopySchema.safeParse({
        name: '照归剑',
        desc: '霜纹映月。',
        physicalAtk: 999,
      }).success,
    ).toBe(false);
  });
});
