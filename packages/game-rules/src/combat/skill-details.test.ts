import { EffectType, TargetSide } from '@daoyou/combat-core/enums';
import { describe, expect, it } from 'vitest';
import { combatV6SkillDetails } from './skill-details.js';

describe('combat skill previews', () => {
  it('keeps conditional and success effects qualified and hides formulas', () => {
    const details = combatV6SkillDetails(
      [
        {
          id: 'preview',
          name: '预览',
          tags: [],
          targeting: { side: TargetSide.Enemy },
          effects: [
            {
              type: EffectType.Strike, kind: 'physical',
              power: 'source.physicalAtk * 2',
              when: { targetHpRatioBelow: 0.5 },
            },
          ],
          successEffects: [{ type: EffectType.RestoreMp, power: 0 }],
        },
      ],
      [],
    );
    expect(details.preview).toEqual({
      category: 'spell',
      description: '满足条件时：造成[[物理伤害]]；施放成功后：恢复法力',
    });
  });

  it('shows trigger probability and damage as percentages without an empty outcome', () => {
    const targeting = { side: TargetSide.Enemy };
    const details = combatV6SkillDetails([
      { id: 'beast.golden-strike', name: '招财进宝', tags: [], targeting, effects: [] },
      { id: 'proc', name: '触发', tags: [], targeting, effects: [
        { type: EffectType.RandomBranch, branchId: 'proc', chance: 0.13,
          successEffects: [{ type: EffectType.RestoreMp, power: 1 }], failureEffects: [] },
      ] },
    ], [], { includeBeastFlavor: false });
    expect(details['beast.golden-strike']?.description).toContain('8% 概率打出普通非暴击伤害的 400%');
    expect(details.proc?.description).toBe('13% 概率恢复法力');
  });
});
