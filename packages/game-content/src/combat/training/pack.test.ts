import { describe, expect, it } from 'vitest';
import raw from './data/training.json' with { type: 'json' };
import { loadTrainingPack } from './pack.js';

describe('训练遭遇配置', () => {
  it('拒绝错误引用、玩家阵位冲突、缺失档位与无效表达式', () => {
    const ref = structuredClone(raw);
    ref.templates[0].turns = ['combat.training.skill.missing'];
    expect(() => loadTrainingPack(ref)).toThrow('技能引用');
    const slots = structuredClone(raw);
    slots.encounters[0].participants[0].side = 0;
    expect(() => loadTrainingPack(slots)).toThrow('玩家阵位');
    const tiers = structuredClone(raw);
    tiers.tiers[1].level = 60;
    expect(() => loadTrainingPack(tiers)).toThrow('完整配置');
    const expression = structuredClone(raw);
    expression.skills[3].effects[0].power = 'missing + 1';
    expect(() => loadTrainingPack(expression)).toThrow('power');
  });
});
