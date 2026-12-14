import { JIUJIE_COMBAT } from "./jiujie-pack.js";
import { JIUJIE_PATHS } from "./jiujie-path-pack.js";
import { SECT_METHODS } from "./method-pack.js";
import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';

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
  ThunderPrison: "jiujie.skill.thunder_prison",
  FivefoldJudgment: "jiujie.skill.fivefold_judgment",
  SkyRumble: "jiujie.skill.sky_rumble",
  ClarityRite: "jiujie.skill.clarity_rite",
  DrawLightning: "jiujie.skill.draw_lightning",
  TwinThunder: "jiujie.skill.twin_thunder",
  HeavenlyTribulation: "jiujie.skill.heavenly_tribulation",
  ThunderEdict: "jiujie.skill.thunder_edict",
} as const
export const JIUJIE_STATUS_ID = {
  TribulationMark: "jiujie.status.tribulation_mark",
  Clarity: "jiujie.status.clarity",
  Lightning: "jiujie.status.lightning",
  SeveredMeridians: "jiujie.status.severed_meridians",
} as const

export const JIUJIE_V6_DEFINITION: SectDefinitionV6 = {
  id: JIUJIE_V6_ID,
  name: "九劫天宫",
  methods: SECT_METHODS.jiujie,
  skills: JIUJIE_COMBAT.baseSkills,
  statuses: JIUJIE_COMBAT.statuses,
  paths: JIUJIE_PATHS,
}
