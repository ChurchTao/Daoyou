import { configuredHook, passiveMechanics } from './combat-effect-shapes.js';
import { BUILTIN_SKILL_ID } from '@daoyou/combat-core/constants';
import { EffectType, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { z } from 'zod';
import raw from './data/lingxiao-paths.json' with { type: 'json' };
import { validateSectExpressions } from './authoring-expressions.js';
import { LINGXIAO_COMBAT } from './lingxiao-pack.js';
import { lxHook, lxId, lxModifier, lxPanel, lxText } from './lingxiao-shapes.js';
import { sectSkillLearning } from './skill-learning.js';

const patch = z.strictObject({ skillId: lxId, operation: z.literal('replaceStatusId'), from: lxId, to: lxId });
export const LingxiaoPathsPackShape = z.strictObject({
  $schema: z.string().optional(), formatVersion: z.literal(1), contentRevision: z.number().int().positive(),
  passives: z.array(z.strictObject({ id: lxId, name: lxText, description: lxText.optional(), hooks: z.array(z.union([lxHook, configuredHook])).optional(),
    modifiers: z.array(lxModifier).optional(), ...passiveMechanics })).min(1),
  paths: z.array(z.strictObject({
    id: lxId, name: lxText, description: lxText, requiresConnectedNodes: z.literal(true),
    nodes: z.array(z.strictObject({
      id: lxId, name: lxText, layer: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]),
      slot: z.union([z.literal(1), z.literal(2), z.literal(3)]), description: lxText,
      automatic: z.literal(true).optional(), panel: lxPanel.optional(), patches: z.array(patch).optional(),
      passives: z.array(lxId).optional(),
    })).length(21),
  })).length(2),
});

export function loadLingxiaoPathsPack(data: unknown) {
  const result = LingxiaoPathsPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const all = new Set<string>();
    const statusIds = new Set(LINGXIAO_COMBAT.statuses.map(status => status.id));
    const skills = new Map(LINGXIAO_COMBAT.baseSkills.map(skill => [skill.definition.id, skill.definition]));
    const barrierIds = new Set([...skills.values()].flatMap(skill => skill.effects.flatMap(effect =>
      effect.type === EffectType.ApplyBarrier ? [effect.id] : [])));
    const passiveIds = new Set(pack.passives.map(passive => passive.id));
    const usedPassives = new Set<string>();
    const unique = (id: string, path: (string | number)[]) => {
      if (all.has(id)) issue(path, '重复 ID：' + id);
      all.add(id);
    };
    function references(value: unknown, path: (string | number)[]) {
      if (Array.isArray(value)) { value.forEach((child, i) => references(child, [...path, i])); return; }
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        const check = (ids: string[], valid: (id: string) => boolean) => {
          for (const id of ids) if (!valid(id)) issue([...path, key], '引用不存在：' + id);
        };
        if (['statusId', 'from', 'to'].includes(key)) check([child as string], id => statusIds.has(id));
        if (key === 'requireStatusIds') check(child as string[], id => statusIds.has(id));
        if (key === 'skillId') check([child as string], id => skills.has(id));
        if (key === 'skillIds') check(child as string[], id => skills.has(id) || id === BUILTIN_SKILL_ID.Attack);
        if (['sourceBarrierId', 'lowHpBarrierId'].includes(key)) check([child as string], id => barrierIds.has(id));
        references(child, [...path, key]);
      }
    }
    pack.passives.forEach((passive, i) => {
      unique(passive.id, ['passives', i, 'id']);
      try { sectSkillLearning(passive.id); } catch { issue(['passives', i, 'id'], '缺少学习关系'); }
    });
    pack.paths.forEach((path, i) => {
      unique(path.id, ['paths', i, 'id']);
      const slots = new Set<string>();
      path.nodes.forEach((node, j) => {
        const field = ['paths', i, 'nodes', j];
        unique(node.id, [...field, 'id']);
        const key = node.layer + '.' + node.slot;
        if (slots.has(key)) issue(field, '层级槽位重复：' + node.id);
        slots.add(key);
        if (Boolean(node.automatic) !== (node.layer === 7 && node.slot !== 2))
          issue([...field, 'automatic'], '第七层中央可选，两侧自动解锁');
        for (const id of node.passives ?? []) {
          if (!passiveIds.has(id)) issue([...field, 'passives'], '引用不存在：' + id);
          usedPassives.add(id);
        }
        node.patches?.forEach(({ skillId, from }, k) => {
          if (!skills.get(skillId)?.effects.some(effect => effect.type === EffectType.ApplyStatus && effect.statusId === from))
            issue([...field, 'patches', k, 'from'], '技能没有待替换状态：' + from);
        });
      });
    });
    for (const id of passiveIds) if (!usedPassives.has(id)) issue(['passives', id], '被动未被节点引用');
    references(pack, []);
    validateSectExpressions(pack, issue);
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/lingxiao-paths.json', data, result.error.issues));
  return result.data;
}

export function compileLingxiaoPaths(pack: ReturnType<typeof loadLingxiaoPathsPack>): [SectPathDefV6, SectPathDefV6] {
  const passives = new Map(pack.passives.map(p => [p.id, {
    ...sectSkillLearning(p.id), kind: 'passive',
    definition: { id: p.id, name: p.name, description: p.description, modifiers: p.modifiers, resultModifiers: p.resultModifiers, ownedPetProtection: p.ownedPetProtection,
      tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [], hooks: p.hooks },
  } satisfies SectSkillDefV6]));
  const paths = pack.paths.map(({ nodes, ...path }) => ({
    ...path,
    nodes: nodes.map(({ passives: refs, ...node }) => ({
      ...node, pathId: path.id, ...(refs ? { passives: refs.map(id => passives.get(id)!) } : {}),
    })),
  }));
  return [paths[0], paths[1]];
}
export const LINGXIAO_PATHS = compileLingxiaoPaths(loadLingxiaoPathsPack(raw));
