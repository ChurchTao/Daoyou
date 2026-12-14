import { YOUDU_COMBAT } from "./youdu-pack.js";
import { YOUDU_PATHS } from "./youdu-path-pack.js";
import { SECT_METHODS } from "./method-pack.js";
import type { SectDefinitionV6 } from "@daoyou/game-domain/combat";

export const YOUDU_V6_ID = "youdu" as const
export const YOUDU_PATH_ID = {
  SoulJudge: "youdu.path.soul_judge",
  PoisonMaster: "youdu.path.poison_master",
} as const
export const YOUDU_METHOD_ID = {
  Canon: "youdu.method.canon",
  Judge: "youdu.method.judge",
  Wither: "youdu.method.wither",
  Shadow: "youdu.method.shadow",
  Asura: "youdu.method.asura",
  Insight: "youdu.method.insight",
} as const
export const YOUDU_SKILL_ID = {
  Edict: "youdu.skill.edict",
  Wither: "youdu.skill.wither",
  SoulSeal: "youdu.skill.soul_seal",
  Insight: "youdu.skill.insight",
  Dispel: "youdu.skill.dispel",
  Stealth: "youdu.skill.stealth",
  Siphon: "youdu.skill.siphon",
  SoulChase: "youdu.skill.soul_chase",
  Sacrifice: "youdu.skill.sacrifice",
} as const
export const YOUDU_STATUS_ID = {
  Poison: "youdu.status.poison",
  SoulSeal: "youdu.status.soul_seal",
  Insight: "youdu.status.insight",
  Stealth: "youdu.status.stealth",
  StealthLock: "youdu.status.stealth_lock",
  Siphon: "youdu.status.siphon",
  PoisonMana: "youdu.status.poison_mana",
  SacrificeLock: "youdu.status.sacrifice_lock",
  Sacrifice: "youdu.status.sacrifice",
  Rest: "youdu.status.rest",
  Emptiness: "youdu.status.emptiness",
  SoulChase: "youdu.status.soul_chase",
  ReturnForce: "youdu.status.return_force",
} as const

export const YOUDU_V6_DEFINITION: SectDefinitionV6 = {
  id: YOUDU_V6_ID,
  name: "幽都",
  methods: SECT_METHODS.youdu,
  skills: YOUDU_COMBAT.baseSkills,
  statuses: YOUDU_COMBAT.statuses,
  paths: YOUDU_PATHS,
}
