import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { EffectType, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { normalizeCombatAuthoring } from './combat-authoring.js';
import { combatExpression, combatModifier, configuredEffect, configuredHook, passiveMechanics } from './combat-effect-shapes.js';
import { SECT_COMBAT_FORMAT_VERSION, type compileCombatPack } from './combat-pack.js';
import { compileSectSkill, SECT_SKILL_LEARNING } from './skill-learning.js';
import { validatePackStatuses, visitCombatRecords } from './status-references.js';

const id = z.string().regex(/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/);
const text = z.string().min(1);
const ids = z.array(id);
const panel = z.array(z.strictObject({
  attr: z.enum(ATTR_NAMES),
  mode: z.enum(['add', 'multiply']),
  value: z.number().finite(),
  perCharacterLevel: z.literal(true).optional(),
  sourceFact: text.optional(),
}));
const patches = z.array(z.discriminatedUnion('operation', [
  z.strictObject({ skillId: id, operation: z.literal('setCostMp'), value: combatExpression }),
  z.strictObject({ skillId: id, operation: z.literal('setTargetCount'), value: combatExpression }),
  z.strictObject({ skillId: id, operation: z.literal('setTags'), value: z.array(z.enum(SkillTag)).min(1) }),
  z.strictObject({ skillId: id, operation: z.literal('setDescription'), value: text }),
  z.strictObject({ skillId: id, operation: z.literal('replaceStatusId'), from: id, to: id }),
]));
const identity = { id, name: text, description: text };

const node = z.strictObject({
  ...identity,
  layer: z.literal([1, 2, 3, 4, 5, 6, 7]),
  slot: z.literal([1, 2, 3]),
  automatic: z.boolean().optional(),
  attributeBonus: z.strictObject({
    attr: z.enum(['strength', 'speed']), perCharacterLevel: z.number().positive(),
  }).optional(),
  panel: panel.optional(),
  passives: ids.optional(),
  grantSkills: ids.optional(),
  revokeSkillIds: ids.optional(),
  patches: patches.optional(),
});
const path = z.strictObject({
  ...identity,
  requiresConnectedNodes: z.literal(true),
  terminalRewardsOnSelection: z.literal(true).optional(),
  unitTags: z.array(text).optional(),
  resources: ids.optional(),
  panel: panel.optional(),
  foundationPassives: ids.optional(),
  grantSkills: ids.optional(),
  revokeSkillIds: ids.optional(),
  patches: patches.optional(),
  nodes: z.array(node).length(21),
});
export const normalizedPathPackShape = z.strictObject({
  $schema: text.optional(),
  formatVersion: z.literal(SECT_COMBAT_FORMAT_VERSION),
  contentRevision: z.number().int().positive(),
  passives: z.array(z.strictObject({
    ...identity,
    description: text.optional(),
    kind: z.enum(['passive', 'internal']).optional(),
    school: text.optional(),
    hooks: z.array(configuredHook).min(1).optional(),
    modifiers: z.array(combatModifier).min(1).optional(),
    ...passiveMechanics,
  })),
  paths: z.tuple([path, path]),
});

type PathPack = z.infer<typeof normalizedPathPackShape>;
type CombatPack = ReturnType<typeof compileCombatPack>;
type Location = (string | number)[];

export function parsePathPack(data: unknown, school: string, combat: CombatPack, learning = SECT_SKILL_LEARNING): PathPack {
  const filename = `content/data/${school}-paths.json`;
  let normalized: unknown;
  try {
    normalized = normalizeCombatAuthoring(data, { effectShape: configuredEffect });
  } catch (error) {
    throw new Error(`${filename}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const result = normalizedPathPackShape.superRefine((pack, ctx) => {
    const issue = (location: Location, message: string) => ctx.addIssue({ code: 'custom', path: location, message });
    const skills = new Map(combat.skills.map(skill => [skill.definition.id, skill]));
    const resources = new Set(combat.resources.map(resource => resource.id));
    const statusIds = new Set(combat.statuses.map(status => status.id));
    const allIds = new Set([...skills.keys(), ...statusIds, ...resources]);
    const passiveIds = new Set([
      ...pack.passives.map(passive => passive.id),
      ...combat.skills.filter(skill => skill.kind !== 'active').map(skill => skill.definition.id),
    ]);
    const usedPassives = new Set<string>();
    const applyingSkills = new Map<string, Set<string>>();
    const barriers = new Set<string>();
    for (const [id, skill] of skills) {
      const appliedStatuses = new Set<string>();
      visitCombatRecords(skill.definition, effect => {
        if (effect.type === EffectType.ApplyStatus && typeof effect.statusId === 'string') appliedStatuses.add(effect.statusId);
        if (effect.type === EffectType.ApplyBarrier && typeof effect.id === 'string') barriers.add(effect.id);
      });
      applyingSkills.set(id, appliedStatuses);
    }
    const declare = (id: string, location: Location) => {
      if (!id.startsWith(school + '.')) issue(location, 'ID 不属于当前宗门：' + id);
      if (allIds.has(id)) issue(location, '重复 ID：' + id);
      allIds.add(id);
    };
    const references = (ids: string[] | undefined, valid: { has(id: string): boolean }, label: string, location: Location) => {
      const seen = new Set<string>();
      ids?.forEach((id, i) => {
        if (!valid.has(id)) issue([...location, i], label + '引用不存在：' + id);
        if (seen.has(id)) issue([...location, i], '重复' + label + '引用：' + id);
        seen.add(id);
      });
    };
    const validateLoadout = (
      entry: { grantSkills?: string[]; revokeSkillIds?: string[]; patches?: z.infer<typeof patches> },
      passiveRefs: string[] | undefined,
      passiveField: string,
      location: Location,
    ) => {
      references(passiveRefs, passiveIds, '被动', [...location, passiveField]);
      passiveRefs?.forEach(id => usedPassives.add(id));
      references(entry.grantSkills, skills, '技能', [...location, 'grantSkills']);
      references(entry.revokeSkillIds, skills, '技能', [...location, 'revokeSkillIds']);
      entry.patches?.forEach((patch, i) => {
        const at = [...location, 'patches', i];
        if (!skills.has(patch.skillId)) issue([...at, 'skillId'], '技能引用不存在：' + patch.skillId);
        else if (patch.operation === 'replaceStatusId' && !applyingSkills.get(patch.skillId)?.has(patch.from))
          issue([...at, 'from'], '技能没有待替换状态：' + patch.from);
      });
    };
    pack.passives.forEach((passive, i) => {
      const at = ['passives', i];
      declare(passive.id, [...at, 'id']);
      if (passive.school !== undefined && passive.school !== school) issue([...at, 'school'], '宗门与内容包不一致');
      if (!Object.hasOwn(learning.skills, passive.id)) issue([...at, 'id'], '缺少技能学习关系');
    });
    pack.paths.forEach((path, i) => {
      const at = ['paths', i];
      declare(path.id, [...at, 'id']);
      references(path.resources, resources, '资源', [...at, 'resources']);
      validateLoadout(path, path.foundationPassives, 'foundationPassives', at);
      const slots = new Set<string>();
      path.nodes.forEach((node, i) => {
        const location = [...at, 'nodes', i];
        declare(node.id, [...location, 'id']);
        const slot = node.layer + '.' + node.slot;
        if (slots.has(slot)) issue(location, '层级槽位重复：' + slot);
        slots.add(slot);
        if (Boolean(node.automatic) !== (node.layer === 7 && node.slot !== 2))
          issue([...location, 'automatic'], '末端奖励位置不正确，第七层只有中央可选，两侧自动解锁');
        if (!node.passives?.length && !node.grantSkills?.length && !node.revokeSkillIds?.length && !node.attributeBonus && !node.panel?.length && !node.patches?.length)
          issue(location, '经脉节点缺少实际效果');
        validateLoadout(node, node.passives, 'passives', location);
      });
    });
    pack.passives.forEach((passive, i) => {
      if (!usedPassives.has(passive.id)) issue(['passives', i, 'id'], '被动未引用：' + passive.id);
    });
    visitCombatRecords(pack, (entry, location) => {
      for (const key of ['sourceBarrierId', 'lowHpBarrierId']) {
        const id = entry[key];
        if (typeof id === 'string' && !barriers.has(id)) issue([...location, key], '护盾引用不存在：' + id);
      }
    });
    validatePackStatuses(pack, school, statusIds, issue);
    validateSectExpressions(normalizedPathPackShape, pack, issue, learning, statusIds, school);
  }).safeParse(normalized);
  if (!result.success) throw new Error(formatContentPackErrors(filename, normalized, result.error.issues));
  return result.data;
}

export function compilePathPack(pack: PathPack, combat: CombatPack, learning = SECT_SKILL_LEARNING): [SectPathDefV6, SectPathDefV6] {
  const passives = new Map<string, SectSkillDefV6>(combat.skills.filter(skill => skill.kind !== 'active').map(skill =>
    [skill.definition.id, skill]));
  for (const { kind = 'passive', ...definition } of pack.passives) {
    passives.set(definition.id, compileSectSkill({
      ...definition, tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [],
    }, kind, learning));
  }
  const resources = new Map(combat.resources.map(resource => [resource.id, resource]));
  const compile = ({ nodes, foundationPassives, grantSkills, resources: resourceIds, ...path }: PathPack['paths'][number]): SectPathDefV6 => ({
    ...path,
    ...(foundationPassives && { foundationPassives: foundationPassives.map(id => passives.get(id)!) }),
    ...(grantSkills && { grantSkills: grantSkills.map(combat.skill) }),
    ...(resourceIds && { resources: resourceIds.map(id => resources.get(id)!) }),
    nodes: nodes.map(({ passives: passiveIds, grantSkills, ...node }) => ({
      ...node,
      pathId: path.id,
      ...(passiveIds && { passives: passiveIds.map(id => passives.get(id)!) }),
      ...(grantSkills && { grantSkills: grantSkills.map(combat.skill) }),
    })),
  });
  return [compile(pack.paths[0]), compile(pack.paths[1])];
}
