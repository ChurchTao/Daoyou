import { validateSectExpressions } from './authoring-expressions.js';
import { configuredHook, passiveMechanics } from './combat-effect-shapes.js';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import raw from './data/tianyan-paths.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
const tyId = z.string().regex(/^tianyan\.[a-z][a-z0-9_.]*$/);

export const TianyanPathsShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  passives: z.array(
    z.strictObject({
      id: tyId,
      name: z.string().min(1),
      description: z.string().min(1),
      hooks: z.array(configuredHook).optional(),
      ...passiveMechanics,
    }),
  ),
  paths: z
    .array(
      z.strictObject({
        id: tyId,
        name: z.string().min(1),
        description: z.string().min(1),
        requiresConnectedNodes: z.literal(true),
        nodes: z
          .array(
            z.strictObject({
              id: tyId,
              name: z.string().min(1),
              description: z.string().min(1),
              layer: z.number().int().min(1).max(7),
              slot: z.number().int().min(1).max(3),
              automatic: z.boolean().optional(),
              panel: z
                .array(
                  z.strictObject({
                    attr: z.enum(ATTR_NAMES),
                    mode: z.enum(['add', 'multiply']),
                    value: z.number().finite(),
                  }),
                )
                .optional(),
              passives: z.array(tyId),
            }),
          )
          .length(21),
      }),
    )
    .length(2),
});
export function loadTianyanPaths(data: unknown) {
  const result = TianyanPathsShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const ids = [
      ...pack.passives,
      ...pack.paths,
      ...pack.paths.flatMap((p) => p.nodes),
    ].map((p) => p.id);
    if (new Set(ids).size !== ids.length) issue([], '重复 ID');
    const used = new Set<string>();
    pack.paths.forEach((p) => {
      if (new Set(p.nodes.map((n) => n.layer + '.' + n.slot)).size !== 21)
        issue(['paths', p.id], '层级槽位重复');
      if (p.nodes.some((n) => Boolean(n.automatic) !== (n.layer === 7 && n.slot !== 2)))
        issue(['paths', p.id], '末端奖励位置不正确');
      for (const id of p.nodes.flatMap(node => node.passives)) {
        used.add(id);
        if (!pack.passives.some(passive => passive.id === id))
          issue(['paths', p.id], '被动引用不存在：' + id);
      }
    });
    for (const p of pack.passives) {
      if (!used.has(p.id)) issue(['passives', p.id], '被动未引用');
      try {
        sectSkillLearning(p.id);
      } catch {
        issue(['passives', p.id], '缺少学习关系');
      }
    }
    validateSectExpressions(pack.passives, (path, message) => issue(['passives', ...path], message));
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'content/data/tianyan-paths.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}
export function compileTianyanPaths(
  pack: ReturnType<typeof loadTianyanPaths>,
): [SectPathDefV6, SectPathDefV6] {
  const passives = new Map(
    pack.passives.map((p) => [
      p.id,
      {
        ...sectSkillLearning(p.id),
        kind: 'passive',
        definition: {
          ...p,
          tags: ['passive'],
          targeting: { side: 'self' },
          effects: [],
        },
      } satisfies SectSkillDefV6,
    ]),
  );
  const paths = pack.paths.map((p) => ({
    ...p,
    nodes: p.nodes.map((n) => ({
      ...n,
      pathId: p.id,
      layer: n.layer as 1 | 2 | 3 | 4 | 5 | 6 | 7,
      slot: n.slot as 1 | 2 | 3,
      passives: n.passives.map((id) => passives.get(id)!),
    })),
  }));
  return [paths[0], paths[1]];
}
export const TIANYAN_PATHS = compileTianyanPaths(loadTianyanPaths(raw));
