import { z } from 'zod';
import { AutoStrategySchema } from '../combat/auto-strategy.js';
import { DropPoolSchema } from '../drops/pool.js';
import { CombatV6ReplayTimelineSchema } from '../combat/replay-schema.js';
import { CombatV6BattleMetadataV1Schema } from '../combat/metadata.js';
import { type createBeastSchema } from '../beasts/schema.js';
import { WildResourcesSchema } from './resources.js';
import type { createInventorySchemas } from '../items/inventory.js';
import type { createWildIndividualSchema } from './individual.js';

const WILD_ENCOUNTER_LIMIT = 3;

export function createWildStateSchemas({ ItemGrantSchema, BeastSchema, WildIndividualSchema }: { ItemGrantSchema: ReturnType<typeof createInventorySchemas>['ItemGrantSchema']; BeastSchema: ReturnType<typeof createBeastSchema>; WildIndividualSchema: ReturnType<typeof createWildIndividualSchema>; }) {
const WildRuntimeSchema = z
  .object({
    runtimeVersion: z.literal('combat_v6_redis_runtime_v1'),
    battleId: z.uuid(),
    userId: z.uuid(),
    cultivatorId: z.uuid(),
    membershipId: z.uuid().nullable(),
    metadata: CombatV6BattleMetadataV1Schema,
    revision: z.number().int().nonnegative(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    latestEventSeq: z.number().int().min(-1),
    itemRewards: z.array(ItemGrantSchema).max(100).optional(),
    dropPool: DropPoolSchema,
    host: z
      .object({
        schemaVersion: z.literal(1),
        hostVersion: z.literal('combat_v6_wild_runtime_v1'),
        nodeId: z.string().min(1),
        playerId: z.string().min(1),
        input: z
          .object({
            seed: z.number().int(),
            unitAppearances: z.record(z.string(), z.unknown()).optional(),
            autoStrategy: AutoStrategySchema.optional(),
            versions: z
              .object({
                engineVersion: z.enum(['combat-v6', 'combat-v6.1', 'combat-v6.2']),
                rulesetVersion: z.enum(['daoyou_rules_v8', 'daoyou_rules_v9', 'daoyou_rules_v10', 'daoyou_rules_v11', 'daoyou_rules_v12', 'daoyou_rules_v13']),
                contentVersion: z.literal('daoyou_wild_seeking_content_v2'),
                projectionVersion: z.literal('wild_individual_v3'),
                autoPolicyVersion: z.string().min(1).optional(),
              })
              .strict(),
            units: z.array(z.record(z.string(), z.unknown())).min(2),
            skills: z.array(z.record(z.string(), z.unknown())),
            statusDefs: z.array(z.record(z.string(), z.unknown())),
          })
          .strict(),
        npcStrategies: z.record(
          z.string(),
          z.discriminatedUnion('type', [
            z.object({ type: z.literal('attack') }).strict(),
            z.object({ type: z.literal('defend') }).strict(),
            z
              .object({
                type: z.literal('skill-rotation'),
                skillIds: z.array(z.string()).min(1),
              })
              .strict(),
          ]),
        ),
        combatants: z.array(WildIndividualSchema).min(1).max(WILD_ENCOUNTER_LIMIT),
        state: z
          .object({
            round: z.number().int().positive(),
            rngState: z.number().int(),
            units: z.array(z.record(z.string(), z.unknown())).min(2),
          })
          .passthrough(),
        rounds: z.array(z.unknown()),
        events: z.array(z.unknown()),
        timeline: CombatV6ReplayTimelineSchema,
      })
      .strict(),
  })
  .strict()
  .refine(
    (v) =>
      v.metadata.sourceType === 'wild-encounter' &&
      v.metadata.payload.nodeId === v.host.nodeId &&
      v.latestEventSeq === v.host.events.length - 1,
  );
const WildSettlementSchema = z
  .object({
    itemRewards: z.array(ItemGrantSchema).max(100).optional(),
    capturedBeasts: z.array(BeastSchema).max(3).optional(),
    beastExperience: z
      .object({
        beastId: z.uuid(),
        amount: z.number().int().nonnegative().max(450),
      })
      .strict()
      .optional(),
    deadBeastIds: z.array(z.uuid()).max(8).optional(),
    beasts: z.array(z.strictObject({ id: z.uuid(), hp: z.int().nonnegative(), mp: z.int().nonnegative(), died: z.boolean() })).max(8).optional(),
    schemaVersion: z.literal(1),
    battleId: z.uuid(),
    userId: z.uuid(),
    cultivatorId: z.uuid(),
    membershipId: z.uuid().nullable(),
    metadata: CombatV6BattleMetadataV1Schema,
    combatVersions: z
      .object({
        engineVersion: z.string(),
        rulesetVersion: z.string(),
        contentVersion: z.string(),
        projectionVersion: z.string(),
        autoPolicyVersion: z.string().min(1).optional(),
      })
      .strict(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    revision: z.number().int().nonnegative(),
    round: z.number().int().positive(),
    entry: WildResourcesSchema,
    final: WildResourcesSchema,
  })
  .strict()
  .refine((v) => v.metadata.sourceType === 'wild-encounter');
return { WildRuntimeSchema, WildSettlementSchema };
}
