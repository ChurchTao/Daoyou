import type {
  Attrs,
  LineupUnit,
  SkillDef,
  StatusDef,
} from '@daoyou/combat-core/types';
import { z } from 'zod';
import type { CombatV6UnitAppearance } from './display.js';

const id = z
  .string()
  .regex(/^[a-z][a-z0-9.-]*$/)
  .max(100);
const name = z.string().trim().min(1).max(80);
const portrait = z
  .string()
  .regex(/^icon:[a-z][a-z0-9-]*$/)
  .max(100);
const ids = z
  .array(id)
  .max(24)
  .refine((values) => new Set(values).size === values.length, '引用重复');
const level = z.number().int().min(0).max(180);
const ratio = z.number().min(0).max(1);
const count = z.number().int().min(1).max(8);
export const ENEMY_TRAINING_STATS = [
  'attackCultivate',
  'defenseCultivate',
  'spellCultivate',
  'resistSpellCultivate',
] as const;
const statKey = z.enum([
  'maxHp',
  'maxMp',
  'physicalAtk',
  'magicAtk',
  'physicalDef',
  'magicDef',
  'speed',
  'hit',
  'dodge',
  'healPower',
  'critRate',
  'spellCritRate',
  'physicalFuryRate',
  'sealHit',
  'sealResist',
  ...ENEMY_TRAINING_STATS,
]);

const statValue = z.number().min(0).max(Number.MAX_SAFE_INTEGER);
export const enemyStatValues = z.partialRecord(statKey, statValue);
const scaleKey = z.enum([
  ...statKey.options,
  'physicalAttackMargin',
  'magicAttackMargin',
]);
export const enemyStatScale = z.partialRecord(
  scaleKey,
  z.number().positive().max(100),
);
export const enemySpawnScale = z.partialRecord(
  scaleKey,
  z.number().positive().max(Number.MAX_SAFE_INTEGER),
);
const attackReference = z.strictObject({
  physical: statValue,
  magic: statValue,
});
const enemyStats = z.strictObject({
  referenceLevel: level,
  base: enemyStatValues,
  growth: z.partialRecord(statKey, z.number().min(0).max(100_000)).optional(),
  attackReference: attackReference.optional(),
});
const trainingCurve = z.strictObject({
  cap: level,
  points: z
    .array(z.tuple([level, z.number().min(0).max(180)]))
    .min(1)
    .max(181)
    .refine(
      (points) =>
        points.every(
          ([level, value], i) =>
            i === 0 || (level > points[i - 1][0] && value >= points[i - 1][1]),
        ),
      '修炼曲线的等级须递增，修炼值不得下降',
    ),
});
const trainingProfile = z.strictObject({
  name,
  curve: id,
  scale: z.number().positive().max(100).default(1),
  variation: level.optional(),
});
export const enemyPortraitSchema = portrait;

const selector = z
  .strictObject({
    side: z.enum(['self', 'ally', 'enemy']),
    binding: id.optional(),
    order: z.enum(['slot', 'rotate', 'lowest-hp']).optional(),
    preferKind: z.enum(['player', 'pet', 'npc']).optional(),
    onlyPreferredWhenPresent: z.boolean().optional(),
    hpAtMost: ratio.optional(),
    anyStatus: ids.optional(),
    withoutStatus: id.optional(),
    min: count.optional(),
    count: count.optional(),
  })
  .refine(
    (value) => (value.min ?? 1) <= (value.count ?? 1),
    '最少目标数高于选取数',
  );

const cadence = z
  .strictObject({
    every: z.number().int().min(2).max(30),
    offset: z.number().int().min(0).max(29),
    includeSlot: z.boolean().optional(),
    except: z.boolean().optional(),
  })
  .refine(({ every, offset }) => offset < every, '回合偏移必须小于周期');

export const enemyTacticsSchema = z.record(
  id,
  z.record(
    id,
    z.strictObject({
      enabled: z.boolean().optional(),
      maxUses: z.number().int().positive().max(30).optional(),
      round: cadence.nullable().optional(),
      targetStatuses: ids.optional(),
    }),
  ),
);
export type EnemyTactics = z.infer<typeof enemyTacticsSchema>;

export const enemyActionSchema = z
  .strictObject({
    id: id.optional(),
    priority: z.number().int().min(0).max(1000),
    optIn: z.literal(true).optional(),
    skill: id.optional(),
    target: selector,
    selfHpAtMost: ratio.optional(),
    selfHas: id.optional(),
    selfLacks: id.optional(),
    maxUses: z.number().int().positive().max(30).optional(),
    round: cadence.optional(),
  })
  .refine(
    ({ skill, maxUses, target }) =>
      skill !== undefined ||
      (maxUses === undefined &&
        target.side === 'enemy' &&
        (target.count ?? 1) === 1),
    '普攻规则只能选取单个敌方目标',
  );

const weightedId = z.strictObject({
  id,
  weight: z.number().positive().max(10000),
});
const loadout = z.strictObject({
  fixed: ids.optional(),
  pool: z
    .strictObject({
      pick: z.number().int().min(1).max(8),
      entries: z.array(weightedId).min(1).max(24),
    })
    .refine(
      ({ pick, entries }) =>
        pick <= entries.length &&
        new Set(entries.map((entry) => entry.id)).size === entries.length,
      '技能池容量不足或候选重复',
    )
    .optional(),
});
const variant = weightedId.extend({
  traits: ids.optional(),
  scale: enemyStatScale.optional(),
  addKits: ids.optional(),
});
const appearance = { id, name, portrait };
const template = z.strictObject({
  ...appearance,
  stats: z.union([id, enemyStats]),
  trainingProfile: id.optional(),
  traits: ids.optional(),
  scale: enemyStatScale.optional(),
  loadout: loadout.optional(),
  variance: z.partialRecord(statKey, z.number().min(0).max(0.5)).optional(),
  variants: z.array(variant).max(24).optional(),
});
const preset = z.strictObject({
  level,
  stats: enemyStatValues,
  kits: ids.optional(),
});
const character = z.strictObject({
  ...appearance,
  defaultPreset: id,
  presets: z.record(id, preset),
});
const kit = z.strictObject({
  id,
  actions: z.array(enemyActionSchema).max(24).optional(),
  passives: ids.optional(),
  statuses: ids.optional(),
});

export const enemyPackSchema = z.strictObject({
  formatVersion: z.literal(1),
  revision: id,
  statProfiles: z.record(id, enemyStats).optional(),
  trainingCurves: z.record(id, trainingCurve).optional(),
  trainingProfiles: z.record(id, trainingProfile).optional(),
  statTraits: z
    .record(
      id,
      z.strictObject({
        name,
        scale: z
          .partialRecord(statKey, z.number().positive().max(100))
          .refine(
            (values) => Object.keys(values).length > 0,
            '特色需要至少一个属性倍率',
          ),
      }),
    )
    .optional(),
  kits: z.array(kit),
  templates: z.array(template),
  characters: z.array(character).optional(),
});

export type EnemyAction = z.infer<typeof enemyActionSchema>;
export type EnemyStatValues = z.infer<typeof enemyStatValues>;
export type EnemyStatScale = z.infer<typeof enemyStatScale>;
export type EnemyPack = z.infer<typeof enemyPackSchema>;
export type EnemyCatalog = EnemyPack & {
  skillDefs: ReadonlyMap<string, SkillDef>;
  statusDefs: ReadonlyMap<string, StatusDef>;
  kitStatusIds: ReadonlyMap<string, readonly string[]>;
};

export type EnemyPlacement = {
  unitId: string;
  slot: number;
  side: LineupUnit['side'];
  bindings?: Readonly<Record<string, string>>;
};
export type EnemySpawn = EnemyPlacement & {
  templateId: string;
  spawnKey: string;
  seed: number;
  level: number | { min: number; max: number };
  name?: string;
  portrait?: string;
  explain?: boolean;
  addKits?: readonly string[];
  addTraits?: readonly string[];
  tactics?: EnemyTactics;
  variantId?: string;
  trainingProfile?: string;
  scale?: EnemyStatScale;
  set?: EnemyStatValues;
  /** Calibrated by the owning scene at the selected level and step. */
  basis?: EnemyStatValues;
  attackReference?: { physical: number; magic: number };
};

export type EnemyPlan = {
  version: 1;
  actions: Omit<EnemyAction, 'optIn'>[];
  bindings: Readonly<Record<string, string>>;
};
export type CompiledEnemy = {
  unit: LineupUnit & { id: string; attrs: Attrs };
  appearance: CombatV6UnitAppearance;
  plan: EnemyPlan;
  skills: SkillDef[];
  statusDefs: StatusDef[];
  source:
    | { kind: 'character'; id: string; presetId: string; revision: string }
    | {
        kind: 'template';
        id: string;
        revision: string;
        seed: number;
        spawnKey: string;
        variantId?: string;
        traits?: string[];
        trainingProfile?: string;
      };
  appliedKits: string[];
  statsTrace?: {
    reference: EnemyStatValues;
    grown: EnemyStatValues;
    scaled: EnemyStatValues;
    sampled: EnemyStatValues;
    locked: EnemyStatValues;
    training?: {
      profile: string;
      name: string;
      curve: string;
      baseline: number;
      rankScale: number;
      multipliers: Partial<
        Record<(typeof ENEMY_TRAINING_STATS)[number], number>
      >;
      offset: number;
      cap: number;
    };
  };
};
