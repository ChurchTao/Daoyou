import { z } from 'zod';

import { LEGACY_SPIRIT_FIELD_CARE_ACTIONS } from '../legacy/spirit-field-types.js';

import { QUALITY_VALUES } from '@daoyou/constants/qualities';

import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';

import { ALCHEMY_MODE_VALUES } from '../consumable.js';

import { SystemMailAudienceSnapshotSchema } from '../mail/audience.js';

import { CombatV6BattleFinishedDataV1Schema } from '../combat/terminal-event.js';

import type { createInventorySchemas } from '../items/inventory.js';

import type { createInventoryEquipmentSchema } from '../equipment/inventory.js';

import type { createBeastTradeSchemas } from '../beasts/trade.js';

export const DOMAIN_EVENT_TYPES = [
  'sect.construction.donated',
  'alchemy.craft.completed',
  'ranking.challenge.completed',
  'dungeon.run.settled',
  'yield.claimed',
  'spirit-field.sown',
  'spirit-field.care.performed',
  'spirit-field.harvest.completed',
  'spirit-field.upgraded',
  'cultivator.realm.changed',
  'cultivator.growth.observed',
  'yield.collection.completed',
  'mentorship.bound',
  'mentorship.disciple.graduated',
  'mail.created',
  'cultivator.mail-audience.observed',
  'craft.item.created',
  'equipment.forged',
  'market.material.revealed',
  'ranking.position.changed',
  'beast.exceptional.acquired',
  'cultivator.boundary.crossed',
  'sponsorship.order.received',
  'combat.v6.battle.finished',
] as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

export const DomainEventTypeSchema = z.enum(DOMAIN_EVENT_TYPES);

export function createDomainEventDataSchemas({
  ItemGrantSchema,
  InventoryEquipmentSchema,
  BeastTradePreviewSchema,
}: {
  ItemGrantSchema: ReturnType<typeof createInventorySchemas>['ItemGrantSchema'];
  InventoryEquipmentSchema: ReturnType<typeof createInventoryEquipmentSchema>;
  BeastTradePreviewSchema: ReturnType<
    typeof createBeastTradeSchemas
  >['BeastTradePreviewSchema'];
}) {
  const DomainEventDataSchemas = {
    'cultivator.mail-audience.observed': SystemMailAudienceSnapshotSchema,
    'sect.construction.donated': z
      .object({
        cultivatorId: z.uuid(),
        sectId: z.string().min(1).max(64),
        facilityKey: z.string().min(1).max(32),
        spiritStones: z.number().int().positive(),
        constructionPoints: z.number().int().positive(),
        contribution: z.number().int().positive(),
        referenceId: z.string().min(1).max(256),
      })
      .strict(),
    'alchemy.craft.completed': z
      .object({
        cultivatorId: z.uuid(),
        actionInstanceId: z.uuid(),
        mode: z.enum(ALCHEMY_MODE_VALUES),
      })
      .strict(),
    'ranking.challenge.completed': z
      .object({
        cultivatorId: z.uuid(),
        opponentCultivatorId: z.uuid(),
        battleRecordId: z.uuid(),
      })
      .strict(),
    'dungeon.run.settled': z
      .object({
        cultivatorId: z.uuid(),
        runId: z.uuid(),
        mapNodeId: z.string().min(1).max(100),
        outcome: z.enum([
          'completed',
          'retreated_after_battle',
          'abandoned_before_battle',
        ]),
      })
      .strict(),
    'yield.claimed': z
      .object({
        cultivatorId: z.uuid(),
        actionInstanceId: z.uuid(),
        realm: z.enum(REALM_VALUES),
        materialCount: z.number().int().positive().max(100),
        // Absent on legacy queued events; new claims freeze all item facts.
        rewardSnapshot: z
          .strictObject({
            poolId: z.string().min(1),
            poolVersion: z.number().int().positive(),
            items: z
              .array(
                ItemGrantSchema.safeExtend({
                  quantity: z.number().int().min(1).max(1),
                }),
              )
              .min(1)
              .max(8),
          })
          .optional(),
      })
      .strict()
      .refine(
        (data) =>
          !data.rewardSnapshot ||
          data.rewardSnapshot.items.length === data.materialCount,
        '历练奖励总量不一致',
      ),
    'spirit-field.sown': z
      .object({
        cultivatorId: z.uuid(),
        spiritFieldId: z.uuid(),
        plotIndex: z.number().int().min(0).max(5),
        seedMaterialId: z.uuid(),
        plantName: z.string().min(1).max(100),
        seedQuality: z.enum(QUALITY_VALUES),
      })
      .strict(),
    'spirit-field.care.performed': z
      .object({
        cultivatorId: z.uuid(),
        spiritFieldId: z.uuid(),
        plotIndex: z.number().int().min(0).max(5),
        requestId: z.string().min(8).max(128),
        action: z.enum(LEGACY_SPIRIT_FIELD_CARE_ACTIONS),
        plantName: z.string().min(1).max(100),
        seedQuality: z.enum(QUALITY_VALUES),
        careGrade: z.enum(['excellent', 'good', 'neutral', 'strained']),
        careScore: z.number().int().min(0).max(100),
        qiCost: z.number().int().min(0).max(100),
      })
      .strict(),
    'spirit-field.harvest.completed': z
      .object({
        cultivatorId: z.uuid(),
        spiritFieldId: z.uuid(),
        plotIndex: z.number().int().min(0).max(5),
        requestId: z.string().min(8).max(128),
        outcomeKind: z.enum(['herb', 'tcdb', 'spirit_fruit']),
        plantName: z.string().min(1).max(100),
        seedQuality: z.enum(QUALITY_VALUES),
        highestQuality: z.enum(QUALITY_VALUES),
        careScore: z.number().int().min(0).max(100),
        quantity: z.number().int().positive().max(10_000),
      })
      .strict(),
    'spirit-field.upgraded': z
      .object({
        cultivatorId: z.uuid(),
        spiritFieldId: z.uuid(),
        requestId: z.string().min(8).max(128),
        fromLevel: z.number().int().min(0).max(6),
        toLevel: z.number().int().min(0).max(6),
        spentSpiritStones: z.number().int().nonnegative(),
      })
      .strict(),
    'cultivator.realm.changed': z
      .object({
        userId: z.uuid(),
        cultivatorId: z.uuid(),
        actionInstanceId: z.uuid(),
        cultivatorName: z.string().min(1).max(100),
        fromRealm: z.enum(REALM_VALUES),
        fromStage: z.enum(REALM_STAGE_VALUES),
        toRealm: z.enum(REALM_VALUES),
        toStage: z.enum(REALM_STAGE_VALUES),
        major: z.boolean(),
      })
      .strict(),
    'cultivator.growth.observed': z.strictObject({
      cultivatorId: z.uuid(),
      discipline: z.enum(['manuals', 'sect_methods', 'body', 'beasts', 'beast_fusions']),
      value: z.number().int().min(0).max(2_147_483_647),
    }),
    'yield.collection.completed': z.strictObject({
      cultivatorId: z.uuid(),
      actionInstanceId: z.uuid(),
    }),
    'mentorship.bound': z.strictObject({
      relationId: z.uuid(),
      mentorCultivatorId: z.uuid(),
      discipleCultivatorId: z.uuid(),
    }),
    'mentorship.disciple.graduated': z.strictObject({
      relationId: z.uuid(),
      mentorCultivatorId: z.uuid(),
      discipleCultivatorId: z.uuid(),
    }),
    'mail.created': z
      .object({
        mailId: z.uuid(),
        cultivatorId: z.uuid(),
        mailType: z.enum(['system', 'reward']),
        attachmentCount: z.number().int().nonnegative().max(100),
      })
      .strict(),
    'craft.item.created': z
      .object({
        userId: z.uuid(),
        cultivatorId: z.uuid(),
        cultivatorName: z.string().min(1).max(100),
        itemType: z.enum(['artifact', 'skill', 'gongfa', 'consumable']),
        itemId: z.uuid(),
        itemName: z.string().min(1).max(200),
        quality: z.enum(QUALITY_VALUES),
        snapshot: z.record(z.string(), z.unknown()),
        outputs: z.array(z.record(z.string(), z.unknown())).max(8).optional(),
      })
      .strict(),
    'equipment.forged': z.strictObject({
      userId: z.uuid(),
      cultivatorId: z.uuid(),
      cultivatorName: z.string().min(1).max(100),
      equipment: InventoryEquipmentSchema,
    }),
    'market.material.revealed': z
      .object({
        userId: z.uuid(),
        cultivatorId: z.uuid(),
        cultivatorName: z.string().min(1).max(100),
        materialId: z.uuid(),
        materialName: z.string().min(1).max(200),
        quality: z.enum(QUALITY_VALUES),
        snapshot: z.record(z.string(), z.unknown()),
      })
      .strict(),
    'ranking.position.changed': z
      .object({
        userId: z.uuid(),
        cultivatorId: z.uuid(),
        challengerName: z.string().min(1).max(100),
        targetName: z.string().min(1).max(100).optional(),
        realm: z.enum(REALM_VALUES),
        rank: z.number().int().positive(),
        changeType: z.enum(['direct_entry', 'challenge_win', 'vacancy_entry']),
      })
      .strict(),
    'beast.exceptional.acquired': z.strictObject({
      userId: z.uuid(),
      cultivatorId: z.uuid(),
      cultivatorName: z.string().min(1).max(100),
      source: z.enum(['fusion', 'capture']),
      beast: BeastTradePreviewSchema,
    }),
    'cultivator.boundary.crossed': z.strictObject({
      userId: z.uuid(),
      cultivatorId: z.uuid(),
      cultivatorName: z.string().min(1).max(100),
      realm: z.enum(REALM_VALUES),
      realmStage: z.enum(REALM_STAGE_VALUES),
      direction: z.enum(['departed', 'arrived', 'returned']),
    }),
    'sponsorship.order.received': z
      .object({
        orderId: z.uuid(),
        provider: z.literal('afdian'),
        providerOrderId: z.string().min(1).max(80),
      })
      .strict(),
    'combat.v6.battle.finished': CombatV6BattleFinishedDataV1Schema,
  } as const;
  return DomainEventDataSchemas;
}

export type DomainEventData<TType extends DomainEventType> = z.infer<
  ReturnType<typeof createDomainEventDataSchemas>[TType]
>;
