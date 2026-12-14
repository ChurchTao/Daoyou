import type { CombatResourceState, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type {
  CombatV6PanelContribution,
  CombatV6ProjectionDiagnostic,
} from "./projection.js"

export type SectMethodDefV6 = {
  id: string
  slot: 1 | 2 | 3 | 4 | 5 | 6
  name: string
  description?: string
  isPrimary: boolean
  levelFact?: string
  panelLevelCap?: number
  panel?: CombatV6PanelContribution
  additionalPanels?: CombatV6PanelContribution[]
}

export type CombatV6SectId = "lingxiao" | "youdu" | "wuxiang" | "tianyan" | "jiujie" | "bailu" | "wanqiao" | "xiaoyue" | "daleiyin" | "guanghan"

export type SectSkillDefV6 = {
  sourceMethodId: string
  unlockMethodLevel: number
  levelSource?: 'lowestMethod'
  maxEffectiveLevel?: number
  kind: "active" | "passive" | "internal"
  definition: SkillDef
  equipmentRageDiscount?: true
  resourceRequirements?: { kind: 'scalar' | 'queue'; id: string; path: string }[]
  advancedName?: { level: number; name: string }
}

export type SkillPatchV6 =
  | { skillId: string; operation: "setCostMp"; value: number | string }
  | { skillId: string; operation: "setTags"; value: SkillDef["tags"] }
  | { skillId: string; operation: "setDescription"; value: string }
  | { skillId: string; operation: "setTargetCount"; value: number | string }
  | { skillId: string; operation: "replaceStatusId"; from: string; to: string }

export type MeridianNodeDefV6 = {
  /** 仅第七层两侧为自动奖励；中间及前六层为可选节点。 */
  attributeBonus?: { attr: 'strength' | 'speed'; perCharacterLevel: number }
  automatic?: boolean
  legacyReplacementId?: string
  id: string
  name: string
  pathId: string
  layer: 1 | 2 | 3 | 4 | 5 | 6 | 7
  slot: 1 | 2 | 3
  description: string
  panel?: (CombatV6PanelContribution & { perCharacterLevel?: true })[]
  passives?: SectSkillDefV6[]
  grantSkills?: SectSkillDefV6[]
  revokeSkillIds?: string[]
  patches?: SkillPatchV6[]
}

export type SectPathDefV6 = {
  unitTags?: string[]
  id: string
  name: string
  description: string
  requiresConnectedNodes?: boolean
  /** Automatic rewards depend on the selected terminal, not just depth. */
  terminalRewardsOnSelection?: boolean
  panel?: (CombatV6PanelContribution & { perCharacterLevel?: true })[]
  foundationPassives?: SectSkillDefV6[]
  grantSkills?: SectSkillDefV6[]
  revokeSkillIds?: string[]
  resources?: CombatResourceState[]
  patches?: SkillPatchV6[]
  nodes: MeridianNodeDefV6[]
}

export type SectDefinitionV6 = {
  id: CombatV6SectId
  name: string
  methods: SectMethodDefV6[]
  skills: SectSkillDefV6[]
  statuses: StatusDef[]
  paths: [SectPathDefV6, SectPathDefV6]
}

export type SectMeridianLoadoutV6 = {
  pathId: string
  nodeIds: string[]
  revision: number
}

export type SectCombatProgressV6 = {
  version: 1
  sectId: CombatV6SectId
  methods: Record<string, number>
  meridianDepth: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7
  activePathId: string
  meridianLoadouts: [SectMeridianLoadoutV6, SectMeridianLoadoutV6]
}

export type CompileSectCombatV6Input = {
  definition: SectDefinitionV6
  progress: SectCombatProgressV6
  characterLevel: number
}

export type SectCombatProjectionV6 = {
  skills: SkillDef[]
  statusDefs: StatusDef[]
  activeSkillIds: string[]
  passiveSkillIds: string[]
  skillLevels: Record<string, number>
  skillOverrides: SkillDef[]
  equipmentRageDiscountSkillIds: string[]
  combatFacts: Record<string, number>
  resources: CombatResourceState[]
  attributeBonuses?: Partial<Record<'strength' | 'speed', number>>
  panel: CombatV6PanelContribution[]
  unitTags: string[]
  diagnostics: CombatV6ProjectionDiagnostic[]
}

export type CompileSectCombatV6Result =
  | { ok: true; projection: SectCombatProjectionV6 }
  | { ok: false; diagnostics: CombatV6ProjectionDiagnostic[] }
