import { configuredHook, passiveMechanics } from './combat-effect-shapes.js';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { validateSectExpressions } from './authoring-expressions.js';
import raw from './data/jiujie-paths.json' with { type: 'json' };
import { sectSkillLearning } from './skill-learning.js';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { JIUJIE_COMBAT, jjId, validateJiujieReferences } from './jiujie-pack.js';

export const JiujiePathsShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  passives: z.array(
    z.strictObject({
      id: jjId,
      name: z.string().min(1),
      description: z.string().optional(),
      hooks: z.array(configuredHook).optional(),
      ...passiveMechanics,
    }),
  ),
  paths: z
    .array(
      z.strictObject({
        id: jjId,
        name: z.string().min(1),
        description: z.string().min(1),
        requiresConnectedNodes: z.literal(true),
        unitTags: z.array(z.string()).optional(),
        foundationPassives: z.array(jjId),
        resources: z.array(jjId).optional(),
        patches: z.array(z.strictObject({
          skillId: jjId,
          operation: z.literal('setTags'),
          value: z.array(z.enum(SkillTag)),
        })).optional(),
        nodes: z
          .array(
            z.strictObject({
              id: jjId,
              name: z.string().min(1),
              layer: z.number().int().min(1).max(7),
              slot: z.number().int().min(1).max(3),
              description: z.string().min(1),
              automatic: z.boolean().optional(),
              passives: z.array(jjId).optional(),
              panel: z
                .array(
                  z.strictObject({
                    attr: z.enum(ATTR_NAMES),
                    mode: z.enum(['add', 'multiply']),
                    value: z.number().finite(),
                    perCharacterLevel: z.literal(true).optional(),
                    sourceFact: z.literal('lingyaoMagicAtk').optional(),
                  }),
                )
                .optional(),
            }),
          )
          .length(21),
      }),
    )
    .length(2),
});
export function loadJiujiePaths(data: unknown, combat = JIUJIE_COMBAT) {
  const result = JiujiePathsShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const own = [
      ...pack.passives,
      ...pack.paths,
      ...pack.paths.flatMap((p) => p.nodes),
    ].map((x) => x.id);
    if (new Set(own).size !== own.length) issue([], '重复 ID');
    const all = new Set([
      ...own,
      ...combat.skills.map((s) => s.definition.id),
      ...combat.statuses.map((s) => s.id),
    ]);
    validateJiujieReferences(pack, all, issue);
    const used = new Set(
      pack.paths.flatMap((p) => [
        ...p.foundationPassives,
        ...p.nodes.flatMap((n) => n.passives ?? []),
      ]),
    );
    const passives = new Set([...pack.passives.map(p => p.id), ...combat.skills.filter(skill => skill.kind === 'passive').map(skill => skill.definition.id)]);
    for (const id of used)
      if (!passives.has(id)) issue(['paths', id], '被动引用不存在：' + id);
    for (const p of pack.passives) {
      if (!used.has(p.id)) issue(['passives', p.id], '被动未引用');
      try {
        sectSkillLearning(p.id);
      } catch {
        issue(['passives', p.id], '缺少学习关系');
      }
    }
    for (const p of pack.paths) {
      for (const id of p.resources ?? [])
        if (!combat.resources.some(resource => resource.id === id)) issue(['paths', p.id, 'resources'], '资源引用不存在：' + id);
      if (new Set(p.resources).size !== (p.resources?.length ?? 0)) issue(['paths', p.id, 'resources'], '重复资源');
      if (new Set(p.nodes.map((n) => n.layer + '.' + n.slot)).size !== 21)
        issue(['paths', p.id], '层级槽位重复');
      if (
        p.nodes.filter((n) => n.automatic).length !== 2 ||
        p.nodes.some(
          (n) => Boolean(n.automatic) !== (n.layer === 7 && n.slot !== 2),
        )
      )
        issue(['paths', p.id], '末端奖励位置不正确');
    }
    validateSectExpressions(pack, issue);
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'content/data/jiujie-paths.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}
export function compileJiujiePaths(
  pack: ReturnType<typeof loadJiujiePaths>,
  combat = JIUJIE_COMBAT,
): [SectPathDefV6, SectPathDefV6] {
  const passives = new Map<string, SectSkillDefV6>(
    pack.passives.map((p) => [
      p.id,
      {
        ...sectSkillLearning(p.id),
        kind: p.id === 'jiujie.passive.mobile.innate' ? 'passive' : 'internal',
        definition: {
          ...p,
          tags: [SkillTag.Passive],
          targeting: { side: TargetSide.Self },
          effects: [],
        },
      } satisfies SectSkillDefV6,
    ]),
  );
  for (const skill of combat.skills)
    if (skill.kind === 'passive') passives.set(skill.definition.id, skill);
  const paths = pack.paths.map(({ resources, ...p }) => ({
    ...p,
    ...(resources ? { resources: resources.map(id => combat.resources.find(resource => resource.id === id)!) } : {}),
    foundationPassives: p.foundationPassives.map((id) => passives.get(id)!),
    panel: [{ attr: 'sealResist' as const, mode: 'add' as const, value: 0.10, perCharacterLevel: true as const }],
    nodes: p.nodes.map((n) => ({
      ...n,
      layer: n.layer as 1 | 2 | 3 | 4 | 5 | 6 | 7,
      slot: n.slot as 1 | 2 | 3,
      pathId: p.id,
      passives: n.passives?.map((id) => passives.get(id)!),
    })),
  }));
  return [paths[0], paths[1]];
}
export const JIUJIE_PATHS = compileJiujiePaths(loadJiujiePaths(raw));
