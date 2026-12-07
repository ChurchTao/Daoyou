import { describe, expect, it } from 'vitest';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { compileCurrentSectCombatV6 } from './index.js';
import { previewSectAtlasBuild, toggleSectAtlasNode } from './atlas.js';

describe('宗门离线图鉴与构筑预览', () => {
  it('夹取等级、主支心法与解锁深度，拒绝未知或不连通节点而不修改输入', () => {
    const sect = COMBAT_V6_SECT_DEFINITIONS.lingxiao;
    const path = sect.paths[0];
    const node = (layer: number, slot: number) => path.nodes.find(n => n.layer === layer && n.slot === slot)!;
    const input = {
      sectId: sect.id, pathId: path.id, characterLevel: 60,
      methods: { [sect.methods[0].id]: 25, [sect.methods[1].id]: 180 },
      nodeIds: [node(1, 1).id, node(2, 3).id, node(3, 3).id, 'unknown'],
    };
    const before = structuredClone(input);
    const result = previewSectAtlasBuild(input);
    expect(result.ok).toBe(true);
    expect(result.progress.methods[sect.methods[1].id]).toBe(25);
    expect(result.progress.meridianDepth).toBe(2);
    expect(result.selectedNodeIds).toEqual([node(1, 1).id]);
    expect(result.nodeOptions.find(option => option.id === node(3, 3).id)).toMatchObject({ selectable: false });
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(input).toEqual(before);
  });

  it('经脉补丁与末层自动奖励使用正式编译结果，切换节点会清除失联后续', () => {
    const sect = COMBAT_V6_SECT_DEFINITIONS.lingxiao;
    const path = sect.paths[0];
    const nodes = path.nodes.filter(node => !node.automatic && node.slot === 2);
    const input = { sectId: sect.id, pathId: path.id, characterLevel: 180, nodeIds: nodes.map(node => node.id) };
    const result = previewSectAtlasBuild(input);
    const compiled = compileCurrentSectCombatV6({ progress: result.progress, characterLevel: result.characterLevel });
    expect(result.ok).toBe(true);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(result.panel).toEqual(compiled.projection.panel);
    expect(result.automaticNodeIds).toEqual(path.nodes.filter(node => node.automatic).map(node => node.id));
    for (const skill of compiled.projection.skills)
      expect(result.skills.find(entry => entry.id === skill.id)).toMatchObject({ available: true, definition: skill });
    expect(result.skills.some(skill => skill.changedFields.length > 0)).toBe(true);
    expect(toggleSectAtlasNode(input, nodes[0].id).selectedNodeIds).toEqual([]);
  });

  it('只计算完整已知的心法表达式，不把缺失的血量、目标、资源或战斗条件当零', () => {
    const sect = COMBAT_V6_SECT_DEFINITIONS.wanqiao;
    const result = previewSectAtlasBuild({ sectId: sect.id, pathId: sect.paths[0].id, characterLevel: 180 });
    const fields = result.skills.flatMap(skill => skill.numericFields);
    const byLevel = fields.filter(field => typeof field.value === 'string' && field.variables.length > 0 && field.variables.every(variable => variable.name === 'skillLevel'));
    expect(byLevel.length).toBeGreaterThan(0);
    expect(byLevel.every(field => field.resolved !== null)).toBe(true);
    const contextual = fields.filter(field => field.variables.some(variable => !['skillLevel', 'level'].includes(variable.name) && !variable.name.startsWith('known.') && !variable.name.startsWith('knownSkillLevel.')));
    expect(contextual.length).toBeGreaterThan(0);
    expect(contextual.every(field => field.resolved === null)).toBe(true);
    expect(contextual.every(field => field.variables.every(variable => variable.label.length > 0))).toBe(true);
    expect(() => previewSectAtlasBuild({ sectId: 'unknown' as never, pathId: '', characterLevel: 180 })).toThrow('未知宗门');
  });
});
