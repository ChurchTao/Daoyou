import { describe, expect, it } from "vitest"
import type { Attributes } from "@daoyou/game-domain/character"
import type { CultivatorCondition } from "@daoyou/game-domain/condition"
import { compileCharacterPanelV1 } from './character-panel-v1.js';
import { compileBodyCultivationV6 } from './body-cultivation-v6.js';
import { projectCultivatorBaseToCombatV6 } from './project-cultivator-base.js';
import { projectCharacterToCombatV6 } from './project-character.js';
import { type CultivatorBaseCombatInput } from '@daoyou/game-domain/combat';

const BASE_ATTRIBUTES: Attributes = {
  vitality: 10,
  strength: 10,
  spirit: 10,
  endurance: 10,
  speed: 10,
  willpower: 10,
}

function createCondition(hp: number, mp: number): CultivatorCondition {
  return {
    version: 1,
    resources: { hp: { current: hp }, mp: { current: mp } },
    gauges: { pillToxicity: 0 },
    tracks: {
      tempering: {
        vitality: { level: 0, progress: 0 },
        spirit: { level: 0, progress: 0 },
        wisdom: { level: 0, progress: 0 },
        speed: { level: 0, progress: 0 },
        willpower: { level: 0, progress: 0 },
      },
      marrowWash: { level: 0, progress: 0 },
    },
    counters: {
      longTermPillUsesByRealm: {},
      cultivationPillUsesByRealm: {},
      longevityPillUsesByRealm: {},
    },
    statuses: [],
    timestamps: {},
  }
}

function cultivator(
  overrides: Partial<CultivatorBaseCombatInput> = {},
): CultivatorBaseCombatInput {
  return {
    id: "cultivator-a",
    name: "甲",
    realm: "炼气",
    realm_stage: "初期",
    attributes: { ...BASE_ATTRIBUTES },
    ...overrides,
  }
}

describe("character_panel_v1", () => {
  it.each([
    ["vitality", [80, 0, 0, 0, 0, 4, 2]],
    ["strength", [0, 0, 10, 0, 0, 6, 2]],
    ["spirit", [0, 50, 0, 10, 0, 4, 0]],
    ["endurance", [0, 0, 0, 0, 22, 4, 2]],
    ["speed", [0, 0, 0, 0, 0, 0, 15]],
    ["willpower", [0, 50, 0, 0, 0, 16, 0]],
  ] as const)("applies the agreed ten-point contribution for %s", (attribute, expected) => {
    const base = compileCharacterPanelV1(BASE_ATTRIBUTES)
    const next = compileCharacterPanelV1({ ...BASE_ATTRIBUTES, [attribute]: 20 })
    const keys = ["maxHp", "maxMp", "physicalAtk", "magicAtk", "physicalDef", "magicDef", "speed"] as const
    expect(keys.map((key) => next[key] - base[key])).toEqual(expected)
  })

  it("trades spell offense for resistance without changing mana at equal point budgets", () => {
    const offense = compileCharacterPanelV1({ ...BASE_ATTRIBUTES, spirit: 20 })
    const balanced = compileCharacterPanelV1({ ...BASE_ATTRIBUTES, spirit: 15, willpower: 15 })
    const defense = compileCharacterPanelV1({ ...BASE_ATTRIBUTES, willpower: 20 })
    expect([offense.maxMp, balanced.maxMp, defense.maxMp]).toEqual([350, 350, 350])
    expect([offense.magicAtk, balanced.magicAtk, defense.magicAtk]).toEqual([60, 55, 50])
    expect([offense.magicDef, balanced.magicDef, defense.magicDef]).toEqual([48, 54, 60])
  })

  it("matches the all-ten golden panel", () => {
    expect(compileCharacterPanelV1(BASE_ATTRIBUTES)).toEqual({
      physicalAtk: 50,
      magicAtk: 50,
      physicalDef: 32,
      magicDef: 44,
      maxHp: 480,
      maxMp: 300,
      speed: 21,
      hit: 90,
      dodge: 10,
      healPower: 12,
      sealHit: 5,
      sealResist: 5,
      critRate: 0.05,
      spellCritRate: 0.05,
      physicalFuryRate: 0,
    })
  })

  it("floors mixed attributes without mutating the input", () => {
    const attributes: Attributes = {
      vitality: 13.5,
      strength: 12.5,
      spirit: 11.5,
      endurance: 14.5,
      speed: 16.75,
      willpower: 15.5,
    }
    const before = { ...attributes }
    const panel = compileCharacterPanelV1(attributes)

    expect(panel).toMatchObject({
      physicalAtk: 52,
      magicAtk: 51,
      physicalDef: 41,
      magicDef: 58,
      maxHp: 508,
      maxMp: 335,
      speed: 33,
      hit: 96,
      dodge: 16,
      healPower: 18,
      sealHit: 5,
      sealResist: 7,
    })
    expect(attributes).toEqual(before)
  })
})

describe("base cultivator projection", () => {
  it("projects full resources without condition and keeps build fields empty", () => {
    const result = projectCultivatorBaseToCombatV6({
      cultivator: cultivator(),
      side: 0,
      slot: 0,
      resourcePolicy: "full",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.unit).toMatchObject({
      id: "cultivator-a",
      kind: "player",
      level: 5,
      attrs: {
        hp: 480,
        maxHp: 480,
        mp: 300,
        maxMp: 300,
        attackCultivate: 0,
        defenseCultivate: 0,
        spellCultivate: 0,
        resistSpellCultivate: 0,
      },
      skills: [],
      passives: [],
      skillLevels: {},
      skillOverrides: [],
      tags: [],
    })
    expect(result.versions).toEqual({
      engineVersion: "combat-v6.2",
      rulesetVersion: "daoyou_rules_v1",
      contentVersion: "empty_content_v1",
      projectionVersion: "character_panel_v1",
    })
  })

  it("maps realm endpoints to combat levels 5 and 180", () => {
    const first = projectCultivatorBaseToCombatV6({
      cultivator: cultivator(),
      side: 0,
      slot: 0,
      resourcePolicy: "full",
    })
    const last = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ realm: "渡劫", realm_stage: "圆满" }),
      side: 1,
      slot: 0,
      resourcePolicy: "full",
    })

    expect(first.ok && first.unit.level).toBe(5)
    expect(last.ok && last.unit.level).toBe(180)
  })

  it("uses persistent current resources, ignores old maxima, clamps, and warns about statuses", () => {
    const condition = createCondition(9999, -10)
    condition.resources.hp.max = 9999
    condition.resources.mp.max = 9999
    condition.statuses.push({
      key: "weakness",
      stacks: 1,
      source: "battle",
      duration: { kind: "until_removed" },
      createdAt: "2026-09-02T00:00:00.000Z",
      updatedAt: "2026-09-02T00:00:00.000Z",
    })

    const result = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.unit.attrs).toMatchObject({ hp: 480, maxHp: 480, mp: 0, maxMp: 300 })
    expect(result.diagnostics.map((item) => item.code)).toEqual([
      "PERSISTENT_STATUSES_NOT_PROJECTED",
      "RESOURCE_CLAMPED",
      "RESOURCE_CLAMPED",
    ])
  })

  it("rejects missing, non-finite, and depleted persistent resources", () => {
    const missing = projectCultivatorBaseToCombatV6({
      cultivator: cultivator(),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })
    const invalid = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition: createCondition(Number.NaN, 10) }),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })
    const depleted = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition: createCondition(0, 10) }),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })

    expect(missing.ok).toBe(false)
    expect(missing.diagnostics.map((item) => item.code)).toContain("MISSING_PERSISTENT_RESOURCES")
    expect(invalid.ok).toBe(false)
    expect(invalid.diagnostics.map((item) => item.code)).toContain("INVALID_PERSISTENT_RESOURCE")
    expect(depleted.ok).toBe(false)
    expect(depleted.diagnostics.map((item) => item.code)).toContain("PERSISTENT_HP_DEPLETED")
  })

  it("rejects non-finite or negative base attributes", () => {
    const result = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({
        attributes: { ...BASE_ATTRIBUTES, strength: Number.NaN, speed: -1 },
      }),
      side: 0,
      slot: 0,
      resourcePolicy: "full",
    })

    expect(result.ok).toBe(false)
    expect(result.diagnostics.filter((item) => item.code === "INVALID_BASE_ATTRIBUTE")).toHaveLength(2)
  })
})

describe("current body cultivation projection", () => {
  it.each([
    [0, 0, 0],
    [10, 24, 5],
    [20, 48, 10],
    [60, 144, 30],
  ])(
    "compiles life foundation level %i into hp and heal bonuses",
    (level, maxHpBonus, healPowerBonus) => {
      const condition = createCondition(100, 100)
      condition.tracks.bodyCultivation = {
        version: 1,
        realm: "dao_body",
        tracks: {
          skin: { level: 0, progress: 0 },
          sinew_bone: { level: 0, progress: 0 },
          organs: { level: 0, progress: 0 },
          qi_blood: { level, progress: 0 },
          primordial_spirit: { level: 0, progress: 0 },
        },
        milestones: {},
      }

      expect(
        compileBodyCultivationV6(
          condition.tracks.bodyCultivation,
          compileCharacterPanelV1(BASE_ATTRIBUTES),
        ),
      ).toMatchObject({ lifeFoundationLevel: level, maxHpBonus, healPowerBonus })
    },
  )

  it("maps all five tracks without mutating persistent state", () => {
    const condition = createCondition(100, 100)
    condition.tracks.bodyCultivation = {
      version: 1,
      realm: "golden_body",
      tracks: {
        skin: { level: 12, progress: 1 },
        sinew_bone: { level: 13, progress: 2 },
        organs: { level: 14, progress: 3 },
        qi_blood: { level: 15, progress: 4 },
        primordial_spirit: { level: 16, progress: 5 },
      },
      milestones: { legacy: true },
    }
    const before = structuredClone(condition)
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: "full",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.unit.attrs).toMatchObject({
      hp: 516,
      maxHp: 516,
      healPower: 19,
      attackCultivate: 13,
      defenseCultivate: 12,
      spellCultivate: 14,
      resistSpellCultivate: 16,
    })
    expect(result.versions.projectionVersion).toBe("character_build_v6")
    expect(condition).toEqual(before)
  })

  it("defaults missing cultivation to zero and preserves persistent hp", () => {
    const condition = createCondition(400, 200)
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.unit.attrs).toMatchObject({
      hp: 400,
      maxHp: 480,
      mp: 200,
      attackCultivate: 0,
    })
  })

  it("uses the trained max hp for persistent clamping without healing", () => {
    const condition = createCondition(700, 100)
    condition.tracks.bodyCultivation = {
      version: 1,
      realm: "dao_body",
      tracks: {
        skin: { level: 0, progress: 0 },
        sinew_bone: { level: 0, progress: 0 },
        organs: { level: 0, progress: 0 },
        qi_blood: { level: 20, progress: 0 },
        primordial_spirit: { level: 0, progress: 0 },
      },
      milestones: {},
    }
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: "persistent",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.unit.attrs).toMatchObject({ hp: 528, maxHp: 528 })
    expect(result.diagnostics.map((item) => item.code)).toContain("RESOURCE_CLAMPED")
  })

  it("rejects invalid levels and only clamps over-cap projection values", () => {
    const condition = createCondition(100, 100)
    condition.tracks.bodyCultivation = {
      version: 1,
      realm: "dao_body",
      tracks: {
        skin: { level: 61, progress: 0 },
        sinew_bone: { level: -1, progress: 0 },
        organs: { level: 0, progress: 0 },
        qi_blood: { level: 0, progress: 0 },
        primordial_spirit: { level: 0, progress: 0 },
      },
      milestones: {},
    }
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: "full",
    })

    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((item) => item.code)).toEqual(
      expect.arrayContaining(["TRAINING_LEVEL_CLAMPED", "INVALID_TRAINING_LEVEL"]),
    )
    expect(condition.tracks.bodyCultivation.tracks.skin.level).toBe(61)
  })
})
