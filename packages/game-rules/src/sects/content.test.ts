import { describe, expect, it } from "vitest"
import { compileSectDefinitionV6 } from "./compiler.js"
import {
  LINGXIAO_METHOD_ID,
  LINGXIAO_PATH_ID,
  LINGXIAO_SKILL_ID,
  LINGXIAO_V6_DEFINITION,
} from "@daoyou/game-content/sects/lingxiao"
import type { SectCombatProgressV6, SectDefinitionV6 } from "@daoyou/game-domain/combat"

function progress(
  activePathId = LINGXIAO_PATH_ID.Zhanchen,
  nodeIds: string[] = [],
  level = 180,
): SectCombatProgressV6 {
  return {
    version: 1,
    sectId: "lingxiao",
    methods: Object.fromEntries(
      LINGXIAO_V6_DEFINITION.methods.map((method) => [method.id, level]),
    ),
    meridianDepth: 7,
    activePathId,
    meridianLoadouts: [
      {
        pathId: LINGXIAO_PATH_ID.Zhanchen,
        nodeIds: activePathId === LINGXIAO_PATH_ID.Zhanchen ? nodeIds : [],
        revision: 1,
      },
      {
        pathId: LINGXIAO_PATH_ID.Guiyi,
        nodeIds: activePathId === LINGXIAO_PATH_ID.Guiyi ? nodeIds : [],
        revision: 1,
      },
    ],
  }
}

function compile(
  combatProgress: SectCombatProgressV6,
  definition = LINGXIAO_V6_DEFINITION,
  characterLevel = 180,
) {
  definition = structuredClone(definition)
  for (const path of definition.paths) path.requiresConnectedNodes = false // 单独验证编译和节点效果。
  return compileSectDefinitionV6({ definition, progress: combatProgress, characterLevel })
}

function cloneDefinition(): SectDefinitionV6 {
  return structuredClone(LINGXIAO_V6_DEFINITION)
}

describe("红尘剑宗 v6 内容与编译", () => {
  it('没有流派时仍发出心法技能，不算流派节点', () => {
    const bare = progress('', [], 180);
    bare.meridianDepth = 0;
    bare.meridianLoadouts = [
      { pathId: LINGXIAO_PATH_ID.Zhanchen, nodeIds: [], revision: 0 },
      { pathId: LINGXIAO_PATH_ID.Guiyi, nodeIds: [], revision: 0 },
    ];
    const result = compile(bare);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.activeSkillIds).toContain(
      LINGXIAO_SKILL_ID.ShadowStrike,
    );
    expect(result.projection.skills.map((skill) => skill.id)).not.toContain(
      'lingxiao.skill.zhanchen_long_drive',
    );
    expect(result.projection.resources).toEqual([]);
    expect(result.projection.unitTags).toEqual(['sect.lingxiao']);
  });

  it('拒绝心法缺失、越界和分支高于主心法', () => {
    const missing = progress();
    delete missing.methods[LINGXIAO_METHOD_ID.Clarity];
    expect(compile(missing).ok).toBe(false);

    const overCap = progress(LINGXIAO_PATH_ID.Zhanchen, [], 20);
    overCap.methods[LINGXIAO_METHOD_ID.Clarity] = 21;
    expect(compile(overCap, LINGXIAO_V6_DEFINITION, 10)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'METHOD_LEVEL_CAP_EXCEEDED' }),
      ]),
    });

    const branch = progress(LINGXIAO_PATH_ID.Zhanchen, [], 100);
    branch.methods[LINGXIAO_METHOD_ID.Canon] = 99;
    expect(compile(branch)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'BRANCH_METHOD_EXCEEDS_PRIMARY' }),
      ]),
    });
  });

  it('校验双方案、节点归属、解锁深度和同层互斥', () => {
    const wrongLoadouts = progress();
    wrongLoadouts.meridianLoadouts[1].pathId = LINGXIAO_PATH_ID.Zhanchen;
    expect(compile(wrongLoadouts)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_MERIDIAN_LOADOUT' }),
      ]),
    });

    const wrongPath = progress(LINGXIAO_PATH_ID.Zhanchen, [
      'lingxiao.node.guiyi.dull_blade',
    ]);
    expect(compile(wrongPath)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'MERIDIAN_NODE_WRONG_PATH' }),
      ]),
    });

    const locked = progress(LINGXIAO_PATH_ID.Zhanchen, [
      'lingxiao.node.zhanchen.long_shadow',
    ]);
    locked.meridianDepth = 1;
    expect(compile(locked)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'MERIDIAN_NODE_LOCKED' }),
      ]),
    });

    const sameLayer = progress(LINGXIAO_PATH_ID.Zhanchen, [
      'lingxiao.node.zhanchen.light_step',
      'lingxiao.node.zhanchen.hone',
    ]);
    expect(compile(sameLayer)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'MERIDIAN_LAYER_CONFLICT' }),
      ]),
    });
  });

  it('沿嵌套效果替换状态的施加并保留条件引用', () => {
    const authored = cloneDefinition();
    const skill = authored.skills.find(entry => entry.definition.id === LINGXIAO_SKILL_ID.LongDrive)!.definition;
    const from = 'lingxiao.status.wound';
    const to = 'lingxiao.status.wound_heavy';
    skill.effects = [{ type: 'chooseEffects', choices: [{ when: { requireStatusIds: [from] },
      effects: [{ type: 'applyStatus', statusId: from, duration: 2 }] }] }];
    authored.paths[0].patches = [{ skillId: skill.id, operation: 'replaceStatusId', from, to }];
    const result = compile(progress(), authored);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const compiled = result.projection.skillOverrides.find(entry => entry.id === skill.id);
    expect(compiled?.effects).toEqual([{ type: 'chooseEffects', choices: [{ when: { requireStatusIds: [from] },
      effects: [{ type: 'applyStatus', statusId: to, duration: 2 }] }] }]);
  });

  it('拒绝缺失 patch 目标、覆盖冲突和内容 ID 重复', () => {
    const missingTarget = cloneDefinition();
    missingTarget.paths[0].patches = [
      { skillId: 'missing', operation: 'setCostMp', value: 0.4 },
    ];
    expect(compile(progress(), missingTarget)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'PATCH_TARGET_MISSING' }),
      ]),
    });

    const conflict = cloneDefinition();
    const statusPatch = { skillId: LINGXIAO_SKILL_ID.LongDrive, operation: 'replaceStatusId',
      from: 'lingxiao.status.wound', to: 'lingxiao.status.wound_heavy' } as const;
    conflict.paths[0].patches = [statusPatch, { ...statusPatch, to: 'lingxiao.status.wound_short' }];
    expect(
      compile(
        progress(),
        conflict,
      ),
    ).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'PATCH_CONFLICT' }),
      ]),
    });

    const duplicate = cloneDefinition();
    duplicate.statuses[0]!.id = duplicate.skills[0]!.definition.id;
    expect(compile(progress(), duplicate)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'CONTENT_ID_CONFLICT' }),
      ]),
    });

    const missingRevoke = cloneDefinition();
    missingRevoke.paths[0].revokeSkillIds = ['missing'];
    expect(compile(progress(), missingRevoke)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'PATCH_TARGET_MISSING' }),
      ]),
    });
  });

})
