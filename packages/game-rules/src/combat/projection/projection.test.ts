import { describe, expect, it } from "vitest"
import type { Attributes } from "@daoyou/game-domain/character"
import type { CultivatorCondition } from "@daoyou/game-domain/condition"
import { compileCharacterPanelV1 } from './character-panel-v1.js';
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

describe("character_panel_v3", () => {
  it('封命和封抗每五点取整，体魄和神识的治疗贡献相加后取整', () => {
    const attributes = { ...BASE_ATTRIBUTES, vitality: 15, spirit: 19, willpower: 15 };
    expect(compileCharacterPanelV1(attributes)).toMatchObject({ sealHit: 3, sealResist: 3, healPower: 12 });
    expect(compileCharacterPanelV1({ ...attributes, vitality: 35 }).healPower).toBe(15);
    expect(compileCharacterPanelV1({ ...attributes, willpower: 35 }).healPower).toBe(25);
    expect(compileCharacterPanelV1({ ...attributes, spirit: 20, willpower: 20 })).toMatchObject({
      sealHit: 4, sealResist: 4, healPower: 15,
    });
  });

  it('projects each attribute contribution independently', () => {
    for (const [attribute, expected] of [
      ['vitality', [80, 0, 0, 0, 0, 4, 2]],
      ['strength', [0, 0, 10, 0, 0, 6, 2]],
      ['spirit', [0, 50, 0, 10, 0, 4, 0]],
      ['endurance', [0, 0, 0, 0, 22, 4, 2]],
      ['speed', [0, 0, 0, 0, 0, 0, 15]],
      ['willpower', [0, 50, 0, 0, 0, 16, 0]],
    ] as const) {
      const base = compileCharacterPanelV1(BASE_ATTRIBUTES);
      const next = compileCharacterPanelV1({
        ...BASE_ATTRIBUTES,
        [attribute]: 20,
      });
      const keys = [
        'maxHp',
        'maxMp',
        'physicalAtk',
        'magicAtk',
        'physicalDef',
        'magicDef',
        'speed',
      ] as const;
      expect(keys.map((key) => next[key] - base[key])).toEqual(expected);
    }
  });

})

describe("base cultivator projection", () => {
  it('uses persistent current resources, ignores old maxima, clamps, and warns about statuses', () => {
    const condition = createCondition(9999, -10);
    condition.resources.hp.max = 9999;
    condition.resources.mp.max = 9999;
    condition.statuses.push({
      key: 'weakness',
      stacks: 1,
      source: 'battle',
      duration: { kind: 'until_removed' },
      createdAt: '2026-09-02T00:00:00.000Z',
      updatedAt: '2026-09-02T00:00:00.000Z',
    });

    const result = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: 'persistent',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unit.attrs).toMatchObject({
      hp: 480,
      maxHp: 480,
      mp: 0,
      maxMp: 300,
    });
    expect(result.diagnostics.map((item) => item.code)).toEqual([
      'PERSISTENT_STATUSES_NOT_PROJECTED',
      'RESOURCE_CLAMPED',
      'RESOURCE_CLAMPED',
    ]);
  });

  it('rejects missing, non-finite, and depleted persistent resources', () => {
    const missing = projectCultivatorBaseToCombatV6({
      cultivator: cultivator(),
      side: 0,
      slot: 0,
      resourcePolicy: 'persistent',
    });
    const invalid = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition: createCondition(Number.NaN, 10) }),
      side: 0,
      slot: 0,
      resourcePolicy: 'persistent',
    });
    const depleted = projectCultivatorBaseToCombatV6({
      cultivator: cultivator({ condition: createCondition(0, 10) }),
      side: 0,
      slot: 0,
      resourcePolicy: 'persistent',
    });

    expect(missing.ok).toBe(false);
    expect(missing.diagnostics.map((item) => item.code)).toContain(
      'MISSING_PERSISTENT_RESOURCES',
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics.map((item) => item.code)).toContain(
      'INVALID_PERSISTENT_RESOURCE',
    );
    expect(depleted.ok).toBe(false);
    expect(depleted.diagnostics.map((item) => item.code)).toContain(
      'PERSISTENT_HP_DEPLETED',
    );
  });

})

describe("current body cultivation projection", () => {
  it('maps all five tracks without mutating persistent state', () => {
    const condition = createCondition(100, 100);
    condition.tracks.bodyCultivation = {
      version: 1,
      realm: 'golden_body',
      tracks: {
        skin: { level: 12, progress: 1 },
        sinew_bone: { level: 13, progress: 2 },
        organs: { level: 14, progress: 3 },
        qi_blood: { level: 15, progress: 4 },
        primordial_spirit: { level: 16, progress: 5 },
      },
      milestones: { legacy: true },
    };
    const before = structuredClone(condition);
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: 'full',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unit.attrs).toMatchObject({
      hp: 516,
      maxHp: 516,
      healPower: 15,
      attackCultivate: 13,
      defenseCultivate: 12,
      spellCultivate: 14,
      resistSpellCultivate: 16,
    });
    expect(result.versions.projectionVersion).toBe('character_build_v8');
    expect(condition).toEqual(before);
  });

  it('uses the trained max hp for persistent clamping without healing', () => {
    const condition = createCondition(700, 100);
    condition.tracks.bodyCultivation = {
      version: 1,
      realm: 'dao_body',
      tracks: {
        skin: { level: 0, progress: 0 },
        sinew_bone: { level: 0, progress: 0 },
        organs: { level: 0, progress: 0 },
        qi_blood: { level: 20, progress: 0 },
        primordial_spirit: { level: 0, progress: 0 },
      },
      milestones: {},
    };
    const result = projectCharacterToCombatV6({
      equipment: {},
      manuals: { version: 1, revision: 0, learned: [], build: { slots: [] } },
      cultivator: cultivator({ condition }),
      side: 0,
      slot: 0,
      resourcePolicy: 'persistent',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unit.attrs).toMatchObject({ hp: 528, maxHp: 528 });
    expect(result.diagnostics.map((item) => item.code)).toContain(
      'RESOURCE_CLAMPED',
    );
  });

})
