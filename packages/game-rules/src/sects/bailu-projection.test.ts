import {
  BAILU_METHOD_ID as METHOD,
  BAILU_SKILL_ID as SKILL,
  BAILU_V6_DEFINITION as definition,
} from '@daoyou/game-content/sects/bailu';
import { describe, expect, it } from 'vitest';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

function progressFor(pathId: string, level: number) {
  return createEmptySectCombatProgressV6('bailu', pathId,
    Object.fromEntries(definition.methods.map(method => [method.id, level])));
}

function compile(progress: ReturnType<typeof progressFor>, characterLevel = 120) {
  const compiled = compileSectDefinitionV6({ definition, progress, characterLevel });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.projection;
}

describe('白鹿手游心法和经脉', () => {
  it('低级有失魂和诛邪，其他技能按各卷解锁，永久面板贡献各计算一次', () => {
    const progress = progressFor(definition.paths[0].id, 1);
    expect(compile(progress).activeSkillIds).toEqual([SKILL.Shihun, SKILL.Zhuxie]);
    Object.assign(progress.methods, { [METHOD.Canon]: 120, [METHOD.Song]: 120, [METHOD.Edict]: 30,
      [METHOD.Recovery]: 45, [METHOD.Bearing]: 65, [METHOD.Step]: 20 });
    const projection = compile(progress);
    expect(new Set(projection.activeSkillIds)).toEqual(new Set(Object.values(SKILL).filter(id => id !== SKILL.Qingxin)));
    expect(projection.combatFacts).toEqual({ bailu_still_level: 20, bailu_confusion_level: 30 });
    expect(projection.equipmentRageDiscountSkillIds).toEqual([SKILL.Jinsheng]);
    expect(projection.panel.map(({ attr, value }) => [attr, value])).toEqual([
      ['sealHit', 30], ['physicalDef', 48], ['sealResist', 7], ['maxHp', 90], ['maxHp', 130], ['speed', 10],
    ]);
  });

  it('各列第六层均汇入本派唯一终点，两套已保存选点按当前派独立生效', () => {
    for (const column of [1, 2, 3]) {
      const [edict, song] = definition.paths;
      const progress = progressFor(edict.id, 120);
      progress.meridianDepth = 7;
      for (const path of definition.paths) {
        const selected = path.nodes.filter(node => node.layer < 7 && node.slot === column || node.layer === 7 && node.slot === 2);
        expect(selected).toHaveLength(7);
        expect(path.nodes.filter(node => node.layer === 7 && node.automatic).map(node => node.slot)).toEqual([1, 3]);
        progress.meridianLoadouts.find(loadout => loadout.pathId === path.id)!.nodeIds = selected.map(node => node.id);
      }
      const control = compile(progress);
      expect(control.activeSkillIds).toContain(SKILL.Qingxin);
      expect(control.passiveSkillIds).not.toContain('bailu.passive.song.terminal');
      expect(control.panel).toContainEqual({ attr: 'maxHp', mode: 'add', value: 240 });
      progress.activePathId = song.id;
      const damage = compile(progress);
      expect(damage.activeSkillIds).not.toContain(SKILL.Qingxin);
      expect(damage.passiveSkillIds).toContain('bailu.passive.song.terminal');
      expect(damage.panel).toContainEqual({ attr: 'magicAtk', mode: 'add', value: 36 });
    }
  });

  it('仅解锁深度七只获得两边奖励，中央必须连通并主动点选', () => {
    const progress = progressFor(definition.paths[0].id, 120);
    const before = compile(progress);
    progress.meridianDepth = 7;
    const after = compile(progress);
    expect(after.activeSkillIds).toEqual(before.activeSkillIds);
    expect(after.panel.slice(before.panel.length)).toEqual([
      { attr: 'maxHp', mode: 'add', value: 240 }, { attr: 'sealResist', mode: 'add', value: 30 },
    ]);
  });
});
