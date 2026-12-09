import { z } from 'zod';
import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { DamageKind, DamageOrigin, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import type { CombatModifier } from '@daoyou/combat-core/types';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import type { SectPathDefV6, SectSkillDefV6 } from '@daoyou/game-domain/combat';
import { sectSkillLearning } from './skill-learning.js';
import { WANQIAO_COMBAT, validateWanqiaoReferences } from './wanqiao-pack.js';
import { wqId } from './wanqiao-shapes.js';
import raw from './data/wanqiao-paths.json' with { type: 'json' };

export const WanqiaoPathsPackShape = z.strictObject({
  $schema: z.string().optional(), formatVersion: z.literal(1), contentRevision: z.number().int().positive(),
  passives: z.array(z.strictObject({ id: wqId, name: z.string().min(1), description: z.string().min(1) })).min(1),
  paths: z.array(z.strictObject({
    id: wqId, name: z.string().min(1), description: z.string().min(1), requiresConnectedNodes: z.literal(true),
    foundationPassives: z.array(wqId), grantSkills: z.array(wqId), revokeSkillIds: z.array(wqId), resources: z.array(wqId),
    nodes: z.array(z.strictObject({
      id: wqId, name: z.string().min(1), description: z.string().min(1),
      layer: z.number().int().min(1).max(7), slot: z.number().int().min(1).max(3), automatic: z.boolean().optional(),
      passives: z.array(wqId).optional(), grantSkills: z.array(wqId).optional(),
      panel: z.array(z.strictObject({ attr: z.enum(ATTR_NAMES), mode: z.enum(['add', 'multiply']), value: z.number().finite(), perCharacterLevel: z.literal(true).optional() })).optional(),
      })).length(21),
  })).length(2),
});

export function loadWanqiaoPathsPack(data: unknown) {
  const result = WanqiaoPathsPackShape.superRefine((pack, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const entries = [...pack.passives, ...pack.paths, ...pack.paths.flatMap(path => path.nodes)];
    if (new Set(entries.map(entry => entry.id)).size !== entries.length) issue([], '重复 ID');
    const all = new Set([...entries.map(entry => entry.id), ...WANQIAO_COMBAT.skills.map(skill => skill.definition.id), ...WANQIAO_COMBAT.statuses.map(status => status.id), ...WANQIAO_COMBAT.resources.map(resource => resource.id)]);
    validateWanqiaoReferences(pack, all, issue);
    const used = new Set(pack.paths.flatMap(path => [...path.foundationPassives, ...path.nodes.flatMap(node => node.passives ?? [])]));
    for (const passive of pack.passives) {
      if (!used.has(passive.id)) issue(['passives', passive.id], '被动未引用');
      try { sectSkillLearning(passive.id); } catch { issue(['passives', passive.id], '缺少技能学习关系'); }
    }
    for (const path of pack.paths) {
      if (new Set(path.nodes.map(node => `${node.layer}.${node.slot}`)).size !== 21) issue(['paths', path.id], '层级槽位重复');
      if (path.nodes.some(node => Boolean(node.automatic) !== (node.layer === 7 && node.slot !== 2))) issue(['paths', path.id], '末端奖励位置不正确');
      for (const node of path.nodes) if (!node.passives?.length && !node.grantSkills?.length && !node.panel?.length) issue(['paths', path.id, node.id], '经脉节点缺少实际效果');
    }
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/wanqiao-paths.json', data, result.error.issues));
  return result.data;
}

export function compileWanqiaoPathsPack(pack: ReturnType<typeof loadWanqiaoPathsPack>): [SectPathDefV6, SectPathDefV6] {
  const passives = new Map(pack.passives.map(passive => [passive.id, {
    ...sectSkillLearning(passive.id), kind: 'passive',
    definition: { ...passive, school: 'wanqiao', tags: [SkillTag.Passive], targeting: { side: TargetSide.Self },
      effects: [], modifiers: incomingBeastDamage.get(passive.id) },
  } satisfies SectSkillDefV6]));
  const paths = pack.paths.map(path => ({
    ...path, resources: path.resources.map(id => WANQIAO_COMBAT.resources.find(resource => resource.id === id)!),
    foundationPassives: path.foundationPassives.map(id => passives.get(id)!), grantSkills: path.grantSkills.map(WANQIAO_COMBAT.skill),
    nodes: path.nodes.map(node => ({ ...node, pathId: path.id, layer: node.layer as 1 | 2 | 3 | 4 | 5 | 6 | 7, slot: node.slot as 1 | 2 | 3, passives: node.passives?.map(id => passives.get(id)!), grantSkills: node.grantSkills?.map(WANQIAO_COMBAT.skill) })),
  }));
  return [paths[0], paths[1]];
}

const incomingBeastDamage = new Map<string, CombatModifier[]>([
  ['wanqiao.passive.resonance.eye', DamageKind.Physical],
  ['wanqiao.passive.subtlety.wave_guard', DamageKind.Spell],
].map(([id, kind]) => [id, [{
  when: { requireKind: kind as DamageKind, damageOrigins: [DamageOrigin.ActionDirect], expression: 'targetIsPet+targetFact.isBeast > 0' },
  allDamageTakenBonus: -0.04,
}]]));

export const WANQIAO_PATHS = compileWanqiaoPathsPack(loadWanqiaoPathsPack(raw));
