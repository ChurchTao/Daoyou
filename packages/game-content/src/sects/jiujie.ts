import { JIUJIE_COMBAT } from "./jiujie-pack.js";
import { JIUJIE_PATHS } from "./jiujie-path-pack.js";
import { SECT_METHODS } from "./method-pack.js";
import { StatusCategory } from '@daoyou/combat-core/enums';
import type {
  CombatV6ProjectionDiagnostic,
  SectDefinitionV6,
} from '@daoyou/game-domain/combat';

export const JIUJIE_V6_ID = "jiujie" as const
export const JIUJIE_PATH_ID = {
  Law: "jiujie.path.law",
  Thunder: "jiujie.path.thunder",
} as const
export const JIUJIE_METHOD_ID = {
  Canon: "jiujie.method.canon",
  Seal: "jiujie.method.seal",
  Thunder: "jiujie.method.thunder",
  Guardian: "jiujie.method.guardian",
  Pride: "jiujie.method.pride",
  Cloud: "jiujie.method.cloud",
} as const
export const JIUJIE_SKILL_ID = {
  Thunderstorm: "jiujie.skill.thunderstorm",
  FiveThunder: "jiujie.skill.five_thunder",
  ThunderSlash: "jiujie.skill.thunder_slash",
  Suppress: "jiujie.skill.suppress",
  Sweep: "jiujie.skill.sweep_1",
  DivineGuardian: "jiujie.skill.divine_guardian",
  Calm: "jiujie.skill.calm",
  Absorb: "jiujie.skill.absorb",
  Tribulation: "jiujie.skill.tribulation",
} as const
export const JIUJIE_STATUS_ID = {
  Electric: "jiujie.status.electric",
  Suppress: "jiujie.status.suppress",
  Ward: "jiujie.status.ward",
  CalmGuard: "jiujie.status.calm_guard",
} as const

export const JIUJIE_V6_DEFINITION: SectDefinitionV6 = {
  id: JIUJIE_V6_ID,
  name: "九劫天宫",
  methods: SECT_METHODS.jiujie,
  skills: JIUJIE_COMBAT.baseSkills,
  statuses: JIUJIE_COMBAT.statuses,
  paths: JIUJIE_PATHS,
}

export function validateJiujieContentV1(): CombatV6ProjectionDiagnostic[] {
  const diagnostics: CombatV6ProjectionDiagnostic[] = []
  const electric = JIUJIE_V6_DEFINITION.statuses.find((status) => status.id === JIUJIE_STATUS_ID.Electric)
  if (!electric || !electric.sourceBound || electric.kind !== JIUJIE_STATUS_ID.Electric || (electric.maxStacks ?? 1) !== 1 || electric.category !== StatusCategory.Debuff) {
    diagnostics.push({ severity: "error", code: "INVALID_ELECTRIC_STATUS_CONTENT", message: "电芒必须按来源独立、同来源不可叠层" })
  }
  return diagnostics
}
