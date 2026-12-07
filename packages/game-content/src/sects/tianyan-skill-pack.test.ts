import { describe, expect, it } from 'vitest';
import raw from './data/tianyan-skills.json' with { type: 'json' };
import { loadTianyanSkills } from './tianyan-skill-pack.js';

describe('天衍基础技能配置', () => {
  it('拒绝重复五行、未定义技能和未知状态', () => {
    const duplicate = structuredClone(raw);
    duplicate.elemental[1].element = 'wood';
    expect(() => loadTianyanSkills(duplicate)).toThrow('五行必须');
    const missing = structuredClone(raw);
    missing.baseSkillIds[0] = 'tianyan.skill.missing';
    expect(() => loadTianyanSkills(missing)).toThrow('基础技能引用');
    const status = structuredClone(raw);
    status.skills[0].effects[0].statusId = 'tianyan.status.missing';
    expect(() => loadTianyanSkills(status)).toThrow('状态引用不存在');
  });
});
