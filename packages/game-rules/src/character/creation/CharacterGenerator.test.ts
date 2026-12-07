import { describe, expect, it } from 'vitest';
import { buildGeneratedCharacter } from './CharacterGenerator.js';
import type { CultivatorAIRawData } from '@daoyou/game-domain/character/generation';

const buildAIData = (
  overrides: Partial<CultivatorAIRawData> = {},
): CultivatorAIRawData => ({
  name: '林秋',
  gender: '男',
  origin: '青岚山',
  personality: '沉静坚韧',
  background: '少年出身山村，偶得残卷，自此踏上修行之路。',
  element_preferences: ['金', '木', '水', '火'],
  aptitude_score: 78,
  balance_notes: '双目有神，命数稳中带锋。',
  ...overrides,
});

describe('buildGeneratedCharacter', () => {
  it('creates fixed attributes and uses host supplied randomness for age and lifespan', () => {
    const { cultivator } = buildGeneratedCharacter(
      buildAIData({ aptitude_score: 95 }),
      '根骨上佳的修士',
      () => 0.5,
    );
    expect(cultivator.attributes).toEqual({
      vitality: 15,
      strength: 15,
      spirit: 15,
      endurance: 15,
      speed: 15,
      willpower: 15,
    });
    expect(cultivator.unallocated_attribute_points).toBe(25);
    expect(cultivator.age).toBe(17);
    expect(cultivator.lifespan).toBe(110);
  });
});
