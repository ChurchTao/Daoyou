import type { Attrs, SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { REALM_VALUES } from '@daoyou/constants/realms';
import {
  enemyStatScale,
  enemyStatValues,
  type CompiledEnemy,
  type EnemyPack,
} from '@daoyou/game-domain/combat/enemies';
import { z } from 'zod';

export const ADMIN_ENEMY_SAMPLE_LIMIT = 64;
export const ADMIN_ENEMY_JSON_LIMIT = 16_384;

const id = z
  .string()
  .regex(/^[a-z][a-z0-9.-]*$/)
  .max(100);
const seed = z.number().int().min(0).max(0xffffffff);
const level = z.number().int().min(0).max(180);
const sampling = {
  seed,
  minLevel: level,
  maxLevel: level,
  samples: z.number().int().min(1).max(ADMIN_ENEMY_SAMPLE_LIMIT),
  variantId: id.optional(),
  trainingProfile: id.optional(),
  scale: enemyStatScale.optional(),
  set: enemyStatValues.optional(),
};
export const adminEnemySimulationSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('template'),
      templateId: id,
      ...sampling,
    }),
    z.strictObject({
      kind: z.literal('custom'),
      templateJson: z.string().trim().min(1).max(ADMIN_ENEMY_JSON_LIMIT),
      ...sampling,
    }),
    z.strictObject({
      kind: z.literal('invasion'),
      seed,
      realm: z.enum(REALM_VALUES),
      wave: z.number().int().min(1),
      formation: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    }),
  ])
  .refine(
    (value) => value.kind === 'invasion' || value.minLevel <= value.maxLevel,
    {
      message: '最低等级不能高于最高等级',
      path: ['maxLevel'],
    },
  );

export type AdminEnemySimulationInput = z.infer<
  typeof adminEnemySimulationSchema
>;
export type AdminEnemyTemplate = EnemyPack['templates'][number];

export type AdminEnemySimulatorCatalog = {
  revision: string;
  templates: Array<
    AdminEnemyTemplate & {
      stats: NonNullable<EnemyPack['statProfiles']>[string];
    }
  >;
  kits: EnemyPack['kits'];
  statTraits: NonNullable<EnemyPack['statTraits']>;
  trainingProfiles: NonNullable<EnemyPack['trainingProfiles']>;
  formations: Array<{ id: 0 | 1 | 2; label: string }>;
};

export type AdminEnemyExample = Pick<
  CompiledEnemy,
  'unit' | 'appearance' | 'plan' | 'source' | 'statsTrace'
>;

export type AdminEnemyFrequency = { id: string; count: number };

export type AdminEnemySimulationResult = {
  revision: string;
  seed: number;
  entries: AdminEnemyExample[];
  skills: SkillDef[];
  statuses: StatusDef[];
  statTraits: AdminEnemySimulatorCatalog['statTraits'];
} & (
  | {
      kind: 'sampling';
      template: AdminEnemySimulatorCatalog['templates'][number];
      bounds: { min: Attrs; max: Attrs };
      observed: { min: Attrs; max: Attrs; mean: Attrs };
      skillsFrequency: AdminEnemyFrequency[];
      variantsFrequency: AdminEnemyFrequency[];
    }
  | {
      kind: 'invasion';
      realm: (typeof REALM_VALUES)[number];
      wave: number;
      formation: 0 | 1 | 2;
      totalHp: number;
    }
);
