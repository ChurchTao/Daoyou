import { automaticMeridianNodes, connectedMeridianSelection, normalizeMeridianSelection } from './meridian-selection.js';
import { levelPanelValue } from '../combat/panel-contribution.js';
import { EffectType } from '@daoyou/combat-core/enums';
import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import { resolveSectStatusDependencies } from '@daoyou/game-content/sects';
import type { CombatResourceState, SkillDef } from '@daoyou/combat-core/types';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import type {
  CombatV6ProjectionDiagnostic,
  CompileSectCombatV6Input,
  CompileSectCombatV6Result,
  MeridianNodeDefV6,
  SectSkillDefV6,
  SkillPatchV6,
} from '@daoyou/game-domain/combat';

const diagnostic = (
  severity: "warning" | "error",
  code: CombatV6ProjectionDiagnostic["code"],
  message: string,
  path?: string,
): CombatV6ProjectionDiagnostic => ({ severity, code, message, path })

function hasErrors(items: CombatV6ProjectionDiagnostic[]): boolean {
  return items.some((item) => item.severity === "error")
}

function cloneSkill(skill: SkillDef): SkillDef {
  return structuredClone(skill)
}

function allSkillDefs(input: CompileSectCombatV6Input): SectSkillDefV6[] {
  // 多个节点可引用同一份技能；不同定义复用 ID 仍由下方校验拒绝。
  return [...new Set([
    ...input.definition.skills,
    ...input.definition.paths.flatMap((path) => [
      ...(path.foundationPassives ?? []),
      ...(path.grantSkills ?? []),
      ...path.nodes.flatMap((node) => [
        ...(node.passives ?? []),
        ...(node.grantSkills ?? []),
      ]),
    ]),
  ])]
}

function validateDefinition(
  input: CompileSectCombatV6Input,
  diagnostics: CombatV6ProjectionDiagnostic[],
): void {
  const { definition } = input
  if (input.progress.sectId !== definition.id) {
    diagnostics.push(diagnostic("error", "SECT_DEFINITION_MISMATCH", "宗门定义与战斗进度不一致", "sectId"))
  }
  const slots = definition.methods.map((method) => method.slot)
  if (
    definition.methods.length !== 6 ||
    new Set(slots).size !== 6 ||
    ![1, 2, 3, 4, 5, 6].every((slot) => slots.includes(slot as 1)) ||
    definition.methods.filter((method) => method.isPrimary).length !== 1
  ) {
    diagnostics.push(diagnostic("error", "INVALID_METHOD_SET", "宗门必须包含槽位1～6且恰好1本主心法", "definition.methods"))
  }
  if (definition.paths.length !== 2) {
    diagnostics.push(diagnostic("error", "INVALID_ACTIVE_PATH", "宗门必须恰好定义两条流派", "definition.paths"))
  }
  for (const path of definition.paths) {
    for (const node of path.nodes) {
      if (node.pathId !== path.id) diagnostics.push(diagnostic("error", "SECT_DEFINITION_MISMATCH", `节点 ${node.id} 的流派归属不一致`, `definition.paths.${path.id}.nodes.${node.id}`))
      if (Boolean(node.automatic) !== (node.layer === 7 && node.slot !== 2)) {
        diagnostics.push(diagnostic("error", "INVALID_MERIDIAN_LOADOUT", "所有流派统一：第7层中间为可选节点，两侧为自动奖励，前6层均为可选节点", `definition.paths.${path.id}.nodes.${node.id}`))
      }
    }
    for (let layer = 1; layer <= 7; layer++) {
      const nodes = path.nodes.filter((node) => node.layer === layer)
      if (nodes.length !== 3 || new Set(nodes.map((node) => node.slot)).size !== 3) {
        diagnostics.push(diagnostic("error", "INVALID_MERIDIAN_LOADOUT", `${path.name}第${layer}层必须恰好包含3个不同槽位`, `definition.paths.${path.id}`))
      }
    }
  }

  const ids = [
    ...definition.methods.map((method) => method.id),
    ...allSkillDefs(input).map((skill) => skill.definition.id),
    ...definition.statuses.map((status) => status.id),
    ...definition.paths.map((path) => path.id),
    ...new Set(definition.paths.flatMap((path) => (path.resources ?? []).map((resource) => resource.id))),
    ...definition.paths.flatMap((path) => path.nodes.map((node) => node.id)),
  ]
  if (new Set(ids).size !== ids.length) {
    diagnostics.push(diagnostic("error", "CONTENT_ID_CONFLICT", "宗门内容 ID 必须全局唯一", "definition"))
  }
  const methodIds = new Set(definition.methods.map((method) => method.id))
  for (const skill of allSkillDefs(input)) {
    if (!methodIds.has(skill.sourceMethodId)) {
      diagnostics.push(diagnostic("error", "SKILL_SOURCE_METHOD_MISSING", `技能 ${skill.definition.id} 缺少所属心法`, `skills.${skill.definition.id}`))
    }
  }
}

function validateProgress(
  input: CompileSectCombatV6Input,
  diagnostics: CombatV6ProjectionDiagnostic[],
): MeridianNodeDefV6[] {
  const { definition, progress } = input
  const methodIds = definition.methods.map((method) => method.id)
  const progressMethodIds = Object.keys(progress.methods)
  if (progressMethodIds.length !== 6 || methodIds.some((id) => !progressMethodIds.includes(id))) {
    diagnostics.push(diagnostic("error", "INVALID_METHOD_SET", "战斗进度必须完整提供6本心法等级", "progress.methods"))
  }
  const cap = methodLevelCap(Math.max(0, Math.floor(input.characterLevel)))
  for (const method of definition.methods) {
    const level = progress.methods[method.id]
    if (!Number.isFinite(level) || level < 0) {
      diagnostics.push(diagnostic("error", "INVALID_METHOD_LEVEL", `${method.name}等级必须是非负有限数`, `progress.methods.${method.id}`))
    } else if (level > cap) {
      diagnostics.push(diagnostic("error", "METHOD_LEVEL_CAP_EXCEEDED", `${method.name}等级超过境界允许的上限${cap}`, `progress.methods.${method.id}`))
    }
  }
  const primary = definition.methods.find((method) => method.isPrimary)
  const primaryLevel = primary ? progress.methods[primary.id] : undefined
  if (Number.isFinite(primaryLevel)) {
    for (const method of definition.methods.filter((entry) => !entry.isPrimary)) {
      if ((progress.methods[method.id] ?? 0) > primaryLevel!) {
        diagnostics.push(diagnostic("error", "BRANCH_METHOD_EXCEEDS_PRIMARY", `${method.name}不能高于主心法`, `progress.methods.${method.id}`))
      }
    }
  }

  const path = progress.activePathId
    ? definition.paths.find((entry) => entry.id === progress.activePathId)
    : undefined
  if (!progress.activePathId) return []
  if (!path) {
    diagnostics.push(diagnostic("error", "INVALID_ACTIVE_PATH", "当前流派不存在", "progress.activePathId"))
    return []
  }
  const expectedPathIds = new Set(definition.paths.map((entry) => entry.id))
  if (
    progress.meridianLoadouts.length !== 2 ||
    new Set(progress.meridianLoadouts.map((loadout) => loadout.pathId)).size !== 2 ||
    progress.meridianLoadouts.some((loadout) => !expectedPathIds.has(loadout.pathId))
  ) {
    diagnostics.push(diagnostic("error", "INVALID_MERIDIAN_LOADOUT", "两条流派必须各有且只有一套经脉方案", "progress.meridianLoadouts"))
    return []
  }
  for (const candidate of progress.meridianLoadouts) {
    const candidatePath = definition.paths.find((entry) => entry.id === candidate.pathId)
    if (!candidatePath) continue
    for (const nodeId of candidate.nodeIds) {
      if (!candidatePath.nodes.some((node) => node.id === nodeId)) {
        const belongsElsewhere = definition.paths.some((entry) => entry.id !== candidate.pathId && entry.nodes.some((node) => node.id === nodeId))
        diagnostics.push(diagnostic("error", belongsElsewhere ? "MERIDIAN_NODE_WRONG_PATH" : "MERIDIAN_NODE_UNKNOWN", `经脉节点 ${nodeId} 不属于方案 ${candidate.pathId}`, `progress.meridianLoadouts.${candidate.pathId}`))
      }
    }
  }
  const loadout = progress.meridianLoadouts.find((entry) => entry.pathId === path.id)!
  const nodes: MeridianNodeDefV6[] = []
  const selectedLayers = new Set<number>()
  for (const nodeId of normalizeMeridianSelection(path, loadout.nodeIds)) {
    const node = path.nodes.find((entry) => entry.id === nodeId)
    if (!node) {
      const belongsElsewhere = definition.paths.some((entry) => entry.id !== path.id && entry.nodes.some((candidate) => candidate.id === nodeId))
      diagnostics.push(diagnostic("error", belongsElsewhere ? "MERIDIAN_NODE_WRONG_PATH" : "MERIDIAN_NODE_UNKNOWN", `经脉节点 ${nodeId} 不属于当前流派`, `progress.meridianLoadouts.${path.id}`))
      continue
    }
    if (node.layer > progress.meridianDepth) {
      diagnostics.push(diagnostic("error", "MERIDIAN_NODE_LOCKED", `${node.name}所在层尚未解锁`, `progress.meridianLoadouts.${path.id}`))
      continue
    }
    if (selectedLayers.has(node.layer)) {
      diagnostics.push(diagnostic("error", "MERIDIAN_LAYER_CONFLICT", `第${node.layer}层只能选择1个节点`, `progress.meridianLoadouts.${path.id}`))
      continue
    }
    selectedLayers.add(node.layer)
    nodes.push(node)
  }
  for (let layer = 1; layer <= progress.meridianDepth; layer++) {
    if (!selectedLayers.has(layer)) {
      diagnostics.push(diagnostic("warning", "MERIDIAN_SELECTION_INCOMPLETE", `${path.name}第${layer}层尚未选择节点`, `progress.meridianLoadouts.${path.id}`))
    }
  }
  const connected = new Set(connectedMeridianSelection(path, nodes.map(node => node.id)));
  if (connected.size !== nodes.length) diagnostics.push(diagnostic("warning", "MERIDIAN_CONNECTION_INCOMPLETE", "未连通的后续经脉不生效", `progress.meridianLoadouts.${path.id}`));
  return [...nodes.filter(node => connected.has(node.id)), ...automaticMeridianNodes(path, progress.meridianDepth, [...connected])]
    .sort((a, b) => a.layer - b.layer || a.slot - b.slot)
}

function validateResourceBindings(skills: readonly SectSkillDefV6[], resources: readonly CombatResourceState[],
  diagnostics: CombatV6ProjectionDiagnostic[]): void {
  const available = new Set<string>([DAO_RAGE_RESOURCE_ID, ...resources.map(resource => resource.id)]);
  const queueIds = new Set<string>();
  const members = new Set<string>();
  const report = (skill: SectSkillDefV6, field: string, message: string) => {
    diagnostics.push(diagnostic('error', 'SECT_RESOURCE_BINDING_INVALID', message, `skills.${skill.definition.id}.${field}`));
  };
  for (const skill of skills) {
    if (skill.kind === 'active') continue;
    for (const [index, queue] of (skill.definition.resourceQueues ?? []).entries()) {
      queueIds.add(queue.id);
      queue.resourceIds.forEach((id, memberIndex) => {
        if (!available.has(id) || members.has(id))
          report(skill, `resourceQueues.${index}.resourceIds.${memberIndex}`, `流派未提供独立的队列成员资源 ${id}`);
        members.add(id);
      });
    }
  }
  for (const skill of skills) {
    for (const { kind, id, path } of skill.resourceRequirements ?? []) {
      if (kind === 'queue' ? !queueIds.has(id) : !available.has(id) || members.has(id))
        report(skill, path, `构筑未提供${kind === 'queue' ? '队列' : '标量资源'} ${id}`);
    }
  }
}

function patchConflictKey(patch: SkillPatchV6): string {
  return patch.operation === "replaceStatusId"
    ? `${patch.skillId}:status.${patch.from}.id`
    : `${patch.skillId}:${patch.operation}`
}

function replaceStatusApplication(value: unknown, from: string, to: string): void {
  if (!value || typeof value !== 'object') return;
  if ('type' in value && value.type === EffectType.ApplyStatus && 'statusId' in value && value.statusId === from)
    value.statusId = to;
  for (const child of Object.values(value)) replaceStatusApplication(child, from, to);
}

function applyPatch(skill: SkillDef, patch: SkillPatchV6): SkillDef {
  const next = cloneSkill(skill)
  switch (patch.operation) {
    case "setCostMp":
      next.costMp = patch.value
      break
    case "setTags":
      next.tags = [...patch.value]
      break
    case "setDescription":
      next.description = patch.value
      break
    case "setTargetCount":
      next.targeting.count = patch.value
      break
    case "replaceStatusId":
      replaceStatusApplication(next, patch.from, patch.to)
      break
  }
  return next
}

export function effectiveSectSkillLevel(
  skill: Pick<SectSkillDefV6, 'sourceMethodId' | 'levelSource' | 'maxEffectiveLevel'>,
  methodLevels: Readonly<Record<string, number>>,
): number {
  const learnedLevel = skill.levelSource === 'lowestMethod'
    ? Math.min(...Object.values(methodLevels)) : methodLevels[skill.sourceMethodId] ?? 0
  return Math.min(skill.maxEffectiveLevel ?? Infinity, learnedLevel)
}

export function compileSectDefinitionV6(input: CompileSectCombatV6Input): CompileSectCombatV6Result {
  const diagnostics: CombatV6ProjectionDiagnostic[] = []
  validateDefinition(input, diagnostics)
  const selectedNodes = validateProgress(input, diagnostics)
  if (hasErrors(diagnostics)) return { ok: false, diagnostics }

  const methodLevels = input.progress.methods
  const activePath = input.progress.activePathId
    ? input.definition.paths.find((path) => path.id === input.progress.activePathId)
    : undefined
  const grantedSkills = [
    ...input.definition.skills,
    ...(activePath?.foundationPassives ?? []),
    ...(activePath?.grantSkills ?? []),
    ...selectedNodes.flatMap((node) => [...(node.passives ?? []), ...(node.grantSkills ?? [])]),
  ].filter(skill => effectiveSectSkillLevel(skill, methodLevels) >= skill.unlockMethodLevel)
  const definedSkillIds = new Set(allSkillDefs(input).map((skill) => skill.definition.id))
  const revokedIds = new Set([
    ...(activePath?.revokeSkillIds ?? []),
    ...selectedNodes.flatMap((node) => node.revokeSkillIds ?? []),
  ])
  for (const id of revokedIds) {
    if (!definedSkillIds.has(id)) {
      diagnostics.push(diagnostic("error", "PATCH_TARGET_MISSING", `revoke 目标 ${id} 不存在`, `revoke.${id}`))
    }
  }
  if (hasErrors(diagnostics)) return { ok: false, diagnostics }
  const selectedSkills = [...new Set(grantedSkills.filter(skill => !revokedIds.has(skill.definition.id)))];
  // Before a player chooses a path, the base projection has no path resources.
  if (activePath) validateResourceBindings(selectedSkills, activePath.resources ?? [], diagnostics);
  if (hasErrors(diagnostics)) return { ok: false, diagnostics }
  const byId = new Map<string, SkillDef>()
  for (const skill of selectedSkills) {
    const definition = skill.advancedName ? {
      ...skill.definition,
      showActionName: true,
      name: (methodLevels[skill.sourceMethodId] ?? 0) >= skill.advancedName.level
        ? skill.advancedName.name : skill.definition.name,
    } : skill.definition
    byId.set(definition.id, definition)
  }

  const conflicts = new Set<string>()
  const seenSetPatches = new Set<string>()
  const activePatches = [
    ...(activePath?.patches ?? []),
    ...selectedNodes.flatMap((node) => node.patches ?? []),
  ]
  for (const patch of activePatches) {
    const target = byId.get(patch.skillId)
    if (!definedSkillIds.has(patch.skillId)) {
      diagnostics.push(diagnostic("error", "PATCH_TARGET_MISSING", `经脉 patch 目标 ${patch.skillId} 不存在`, `patches.${patch.skillId}`))
      continue
    }
    if (!target) continue
    const key = patchConflictKey(patch)
    if (seenSetPatches.has(key)) {
      conflicts.add(key)
      diagnostics.push(diagnostic("error", "PATCH_CONFLICT", `多个节点同时覆盖 ${key}`, `patches.${patch.skillId}`))
      continue
    }
    seenSetPatches.add(key)
    byId.set(patch.skillId, applyPatch(target, patch))
  }
  if (conflicts.size || hasErrors(diagnostics)) return { ok: false, diagnostics }

  const activeSkillIds: string[] = []
  const passiveSkillIds: string[] = []
  const skillLevels: Record<string, number> = {}
  for (const authored of selectedSkills) {
    const id = authored.definition.id
    skillLevels[id] = effectiveSectSkillLevel(authored, methodLevels)
    if (authored.kind === "active") activeSkillIds.push(id)
    else passiveSkillIds.push(id)
  }

  const patchedIds = new Set(activePatches.map((patch) => patch.skillId))
  for (const skill of selectedSkills)
    if (skill.advancedName) patchedIds.add(skill.definition.id)
  for (const [id, definition] of byId) byId.set(id, prepareBattleDefinition(definition))
  return {
    ok: true,
    projection: {
      skills: [...byId.values()],
      statusDefs: resolveSectStatusDependencies(
        input.definition.statuses.map(status => ({ ...status, school: input.definition.id })), byId.values(),
      ).map(status => structuredClone(status)),
      activeSkillIds: [...new Set(activeSkillIds)],
      passiveSkillIds: [...new Set(passiveSkillIds)],
      skillLevels,
      skillOverrides: [...patchedIds].filter((id) => byId.has(id)).map((id) => byId.get(id)!),
      equipmentRageDiscountSkillIds: [...new Set(selectedSkills.flatMap(skill =>
        skill.equipmentRageDiscount ? [skill.definition.id] : []))],
      combatFacts: Object.fromEntries(input.definition.methods.flatMap(method =>
        method.levelFact ? [[method.levelFact, methodLevels[method.id] ?? 0]] : [])),
      resources: (activePath?.resources ?? []).map((resource) => ({ ...resource })),
      attributeBonuses: selectedNodes.reduce<Partial<Record<'strength' | 'speed', number>>>((bonuses, node) => {
        const bonus = node.attributeBonus
        if (bonus) bonuses[bonus.attr] = (bonuses[bonus.attr] ?? 0) + Math.floor(bonus.perCharacterLevel * input.characterLevel)
        return bonuses
      }, {}),
      panel: [
        ...input.definition.methods.flatMap((method) => {
          const level = Math.min(method.panelLevelCap ?? Infinity, methodLevels[method.id] ?? 0)
          const entries = [...(method.panel ? [method.panel] : []), ...(method.additionalPanels ?? [])]
          return entries.map(entry => ({ ...entry, value: levelPanelValue(entry.attr, entry.value, level) }))
        }),
        ...[...(activePath?.panel ?? []), ...selectedNodes.flatMap(node => node.panel ?? [])]
          .map(({ perCharacterLevel, ...entry }) => perCharacterLevel
            ? { ...entry, value: levelPanelValue(entry.attr, entry.value, input.characterLevel) }
            : entry),
      ],
      unitTags: [`sect.${input.definition.id}`, ...(activePath?.unitTags ?? [])],
      diagnostics,
    },
  }
}
import { methodLevelCap } from './progression-pack.js';
