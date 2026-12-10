import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { combatExpression, configuredHook, passiveMechanics } from './combat-effect-shapes.js';
import raw from './data/daleiyin-paths.json' with { type: 'json' };
import { DALEIYIN_COMBAT } from './daleiyin-pack.js';
import { SECT_SKILL_LEARNING, sectSkillLearning } from './skill-learning.js';

const id = z.string().regex(/^daleiyin\.[a-z][a-z0-9_.]*$/);
const path = pathShape();
export const DaleiyinPathsShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  passives: z.array(z.strictObject({
    id,
    kind: z.enum(['passive', 'internal']),
    name: z.string().min(1),
    description: z.string().min(1).optional(),
    hooks: z.array(configuredHook).min(1).optional(),
    ...passiveMechanics,
  })),
  paths: z.tuple([path, path]),
});

function pathShape() {
  return z.strictObject({
    id,
    name: z.string().min(1),
    description: z.string().min(1),
    requiresConnectedNodes: z.literal(true),
    nodes: z.array(z.strictObject({
      id,
      name: z.string().min(1),
      description: z.string().min(1),
      layer: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]),
      slot: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      automatic: z.literal(true).optional(),
      panel: z.array(z.strictObject({ attr: z.enum(ATTR_NAMES), mode: z.enum(['add', 'multiply']), value: z.number().finite() })).optional(),
      patches: z.array(z.strictObject({ skillId: id, operation: z.enum(['setTargetCount', 'setCostMp']), value: combatExpression })).optional(),
      passives: z.array(id).optional(),
      grantSkills: z.array(id).optional(),
    })).length(21),
  });
}

export function loadDaleiyinPaths(data: unknown, combat = DALEIYIN_COMBAT, learning = SECT_SKILL_LEARNING): [SectPathDefV6, SectPathDefV6] {
  const parsed = DaleiyinPathsShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const ids = [...pack.passives, ...pack.paths, ...pack.paths.flatMap(path => path.nodes)].map(entry => entry.id);
    if (new Set(ids).size !== ids.length) issue([], '重复 ID');
    const statusIds = new Set(combat.statuses.map(status => status.id));
    for (const [i, passive] of pack.passives.entries()) {
      try { sectSkillLearning(passive.id, learning); }
      catch { issue(['passives', i, 'id'], '缺少技能学习关系'); }
      for (const hook of passive.hooks ?? []) for (const effect of hook.effects) {
        collectStatusReferences(effect, statusId => {
          if (!statusIds.has(statusId))
            issue(['passives', i, 'hooks'], '状态引用不存在：' + statusId);
        });
      }
    }
    for (const [i, path] of pack.paths.entries()) {
      if (new Set(path.nodes.map(node => node.layer + '.' + node.slot)).size !== path.nodes.length)
        issue(['paths', i], '层级槽位重复');
      for (const [j, node] of path.nodes.entries()) {
        const at = ['paths', i, 'nodes', j];
        if (Boolean(node.automatic) !== (node.layer === 7 && node.slot !== 2)) issue(at, '末端奖励位置不正确');
        for (const passiveId of node.passives ?? []) {
          if (!pack.passives.some(passive => passive.id === passiveId)) issue(at, '被动引用不存在：' + passiveId);
        }
        for (const skillId of [...(node.grantSkills ?? []), ...(node.patches ?? []).map(patch => patch.skillId)]) {
          try { combat.skill(skillId); }
          catch { issue(at, '技能引用不存在：' + skillId); }
        }
      }
    }
    validateSectExpressions(pack, issue, learning, statusIds);
  }).safeParse(data);
  if (!parsed.success)
    throw new Error(formatContentPackErrors('content/data/daleiyin-paths.json', data, parsed.error.issues));

  const passives = new Map(parsed.data.passives.map(({ kind, ...definition }) => [definition.id, {
    ...sectSkillLearning(definition.id, learning),
    kind,
    definition: { ...definition, tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [] },
  } satisfies SectSkillDefV6]));
  const compile = (path: z.infer<ReturnType<typeof pathShape>>): SectPathDefV6 => ({
    ...path,
    nodes: path.nodes.map(({ passives: ids, grantSkills, ...node }) => ({
      ...node,
      pathId: path.id,
      ...(ids && { passives: ids.map(passiveId => passives.get(passiveId)!) }),
      ...(grantSkills && { grantSkills: grantSkills.map(skillId => combat.skill(skillId)) }),
    })),
  });
  return [compile(parsed.data.paths[0]), compile(parsed.data.paths[1])];
}

function collectStatusReferences(
  effect: z.infer<typeof configuredHook>['effects'][number],
  visit: (statusId: string) => void,
): void {
  if (effect.type === 'applyStatus') visit(effect.statusId);
  if ('afterStrike' in effect)
    for (const child of effect.afterStrike ?? []) if (child.type === 'applyStatus') visit(child.statusId);
}

export const DALEIYIN_PATHS = loadDaleiyinPaths(raw);
