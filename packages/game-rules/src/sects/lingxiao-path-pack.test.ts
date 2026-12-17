import { describe, expect, it } from 'vitest';
import {
  SECTS_LINGXIAO_PATHS_DATA as raw,
  loadLingxiaoPathsPack,
} from '@daoyou/game-content/authoring/sects';
import { LINGXIAO_V6_DEFINITION } from '@daoyou/game-content/sects/lingxiao';
import { compileSectDefinitionV6 } from './compiler.js';
import { canSelectMeridianNode, connectedMeridianSelection } from './meridian-selection.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';

describe('红尘剑宗经脉', () => {
  it('三列均汇入本流派中央终点，两侧只发自动奖励', () => {
    const definition = LINGXIAO_V6_DEFINITION;
    for (const [index, path] of definition.paths.entries()) {
      const final = path.nodes.find(node => node.layer === 7 && node.slot === 2)!;
      const rewards = path.nodes.filter(node => node.layer === 7 && node.automatic);
      expect(rewards).toHaveLength(2);
      for (const slot of [1, 2, 3]) {
        const progress = createEmptySectCombatProgressV6(definition.id, path.id,
          Object.fromEntries(definition.methods.map(method => [method.id, 180])));
        progress.meridianDepth = 7;
        const loadout = progress.meridianLoadouts[index];
        loadout.nodeIds = [...path.nodes.filter(node => node.layer < 7 && node.slot === slot).map(node => node.id), final.id];
        const compile = () => compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
        const result = compile();
        expect(result.ok).toBe(true);
        if (!result.ok) continue;
        const modifiers = result.projection.skills.find(skill => skill.id === final.passives?.[0].definition.id)?.modifiers;
        expect(modifiers).toEqual(index === 0 ? [expect.objectContaining({ physicalAttackFactors: [.85, .95, 1.05, 1.15] })]
          : [expect.objectContaining({ restExemptionChance: .15 })]);
        expect(canSelectMeridianNode(path, loadout.nodeIds, rewards[0])).toBe(false);
        loadout.nodeIds[6] = rewards[0].id;
        expect(connectedMeridianSelection(path, loadout.nodeIds)).toHaveLength(6);
        const withoutTerminal = compile();
        expect(withoutTerminal.ok && withoutTerminal.projection.passiveSkillIds).not.toContain(final.passives?.[0].definition.id);
      }
    }
  });

  it('拒绝重复槽位、无效状态引用与错误的终点配置', () => {
    const duplicate = structuredClone(raw);
    duplicate.paths[0].nodes[1].slot = 1;
    expect(() => loadLingxiaoPathsPack(duplicate)).toThrow('层级槽位重复');
    const wrongStatus = structuredClone(raw);
    const patch = wrongStatus.paths[0].nodes.flatMap(node => node.patches ?? [])[0]!;
    patch.from = 'lingxiao.status.missing';
    expect(() => loadLingxiaoPathsPack(wrongStatus)).toThrow('技能没有待替换状态');
    const wrongEnd = structuredClone(raw);
    wrongEnd.paths[0].nodes[18].automatic = undefined;
    expect(() => loadLingxiaoPathsPack(wrongEnd)).toThrow('第七层只有中央可选');
  });
});
