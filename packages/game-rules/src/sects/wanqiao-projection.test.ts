import { WANQIAO_V6_DEFINITION as definition, WANQIAO_SKILL_ID } from '@daoyou/game-content/sects/wanqiao';
import type { CharacterCombatInput, SectPathDefV6 } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { projectCharacterToCombatV6 } from '../combat/projection/project-character.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

function input(): CharacterCombatInput {
  const player = towerReferenceBuild('wanqiao', '渡劫', '圆满');
  player.sect.methods = Object.fromEntries(definition.methods.map(method => [method.id, 180]));
  return { ...player, side: 0, slot: 0, resourcePolicy: 'full' };
}

function choose(input: CharacterCombatInput, path: SectPathDefV6, depth: number, slot = 1) {
  input.sect!.activePathId = path.id;
  input.sect!.meridianDepth = depth as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  input.sect!.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds =
    Array.from({ length: depth }, (_, i) => path.nodes.find(node => node.layer === i + 1 && !node.automatic && node.slot === (i === 6 ? 2 : slot))!.id);
}

function project(input: CharacterCombatInput) {
  const result = projectCharacterToCombatV6(input);
  expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true);
  if (!result.ok) throw new Error('投影失败');
  return result;
}

describe('万窍山经脉组合与人物投影', () => {
  it('两派三列路线分别汇聚到各自终点，两个满息技能均由心法解锁', () => {
    const covered = new Set<string>();
    for (const path of definition.paths) {
      for (const column of [1, 2, 3]) {
        const route = Array.from({ length: 7 }, (_, index) =>
          path.nodes.find((node) =>
            node.layer === index + 1 && node.slot === (index === 6 ? 2 : column),
          )!,
        );
        const progress = createEmptySectCombatProgressV6('wanqiao', path.id,
          Object.fromEntries(definition.methods.map(method => [method.id, 180])));
        progress.meridianDepth = 7;
        progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds = route.map(node => node.id);
        const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
        expect(result.ok, `${path.id}: ${route.map(node => node.id).join(',')} / ${JSON.stringify(result.ok ? [] : result.diagnostics)}`).toBe(true);
        if (!result.ok) continue;
        for (const node of [...route, ...path.nodes.filter(node => node.automatic)]) covered.add(node.id);
        expect(result.projection.activeSkillIds).toEqual(Object.values(WANQIAO_SKILL_ID));
        expect(route[6].id).toMatch(path.id.endsWith('resonance') ? /far_chime$/ : /cloud_break$/);
        expect(path.nodes.filter(node => node.layer === 7 && !node.automatic)).toHaveLength(1);
      }
    }
    expect(covered).toEqual(new Set(definition.paths.flatMap(
      (path) => path.nodes.map((node) => node.id),
    )));
  });

  it('第七层两侧自动生效，气血上限增加后保持当前气血', () => {
    const build = input();
    build.resourcePolicy = 'persistent';
    build.cultivator.condition!.resources = { hp: { current: 123 }, mp: { current: 45 } };
    const path = definition.paths[1];
    choose(build, path, 6);
    const before = project(build);
    build.sect!.meridianDepth = 7;
    const after = project(build);
    expect(after.unit.attrs.maxHp! - before.unit.attrs.maxHp!).toBe(560);
    expect(after.unit.attrs.hp).toBe(123);
    expect(after.unit.attrs.mp).toBe(45);
  });

  it('六本心法分别给出面板，每项神通读取所属心法', () => {
    const build = input();
    const path = definition.paths[0];
    choose(build, path, 0);
    const progress = build.sect!;
    progress.methods['wanqiao.method.tone'] = 49;
    const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    expect(result.projection.activeSkillIds).not.toContain(WANQIAO_SKILL_ID.Ultimate);
    expect(result.projection.skillLevels[WANQIAO_SKILL_ID.Pierce]).toBe(49);
    expect(result.projection.panel).toMatchObject([
      { attr: 'magicAtk', value: 90 }, { attr: 'magicAtk', value: 24 },
      { attr: 'maxHp', value: 360 }, { attr: 'physicalDef', value: 72 },
      { attr: 'magicDef', value: 72 }, { attr: 'maxMp', value: 360 },
    ]);
    progress.methods['wanqiao.method.tone'] = 50;
    expect(project(build).unit.skills).toContain(WANQIAO_SKILL_ID.Ultimate);
  });
});
