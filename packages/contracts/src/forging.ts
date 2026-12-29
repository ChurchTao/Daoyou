import type { createInventorySchemas } from '@daoyou/game-domain/inventory';
import type { createMailAttachmentSchemas } from '@daoyou/game-domain/mail';
import { z } from 'zod';

import {
  DAO_EQUIPMENT_SLOTS,
  DAO_WEAPON_TYPES,
  ForgeIntentSchema,
  ForgingLevelSchema,
} from '@daoyou/game-domain/equipment';




import {
  ConsumableFactsSchema,
  MaterialFactsSchema,
  SeedFactsSchema,
} from '@daoyou/game-domain/inventory';



const ref = {
  id: z.string().min(1).max(160),
  revision: z.number().int().nonnegative(),
};

export const ForgeRequestSchema = z
  .object({
    requestId: z.uuid(),
    intent: ForgeIntentSchema.optional(),
    weaponType: z.enum(DAO_WEAPON_TYPES).optional(),
    blueprint: z.object(ref).strict(),
    materials: z
      .array(
        z.object({ ...ref, quantity: z.number().int().min(1).max(5) }).strict(),
      )
      .min(1)
      .max(5),
  })
  .strict()
  .refine(
    (v) => new Set(v.materials.map((m) => m.id)).size === v.materials.length,
    '不能重复提交同一材料格',
  );

export type ForgeRequest = z.infer<typeof ForgeRequestSchema>;

export type ForgeView = {
  ownerLevel: number;
  spiritStones: number;
  qi: number;
};

export function createDevGrantSchema({
  ItemGrantSchema,
  MailAttachmentsSchema,
}: {
  ItemGrantSchema: ReturnType<typeof createInventorySchemas>['ItemGrantSchema'];
  MailAttachmentsSchema: ReturnType<
    typeof createMailAttachmentSchemas
  >['MailAttachmentsSchema'];
}) {
  const DevGrantSchema = z
    .object({
      cultivatorId: z.uuid(),
      grants: z
        .array(
          z.discriminatedUnion('type', [
            z
              .object({
                type: z.literal('mail'),
                format: z
                  .enum(['historical', 'new_reward'])
                  .default('new_reward'),
                attachments: MailAttachmentsSchema.min(1).max(20),
              })
              .strict(),
            z
              .object({ type: z.literal('item'), item: ItemGrantSchema })
              .strict(),
            z
              .object({
                type: z.literal('vault-seed'),
                facts: SeedFactsSchema,
                quantity: z.number().int().min(1).max(99),
              })
              .strict(),
            z
              .object({
                type: z.literal('vault-consumable'),
                facts: ConsumableFactsSchema,
                quantity: z.number().int().min(1).max(3960),
              })
              .strict(),
            z
              .object({
                type: z.literal('beast'),
                speciesId: z.string().min(1).max(100),
                level: z.number().int().min(10).max(180).optional(),
                skills: z
                  .array(z.string().min(1).max(160))
                  .min(1)
                  .max(8)
                  .optional(),
              })
              .strict(),
            z
              .object({
                type: z.literal('vault-material'),
                facts: MaterialFactsSchema,
                quantity: z.number().int().min(1).max(3960),
              })
              .strict(),
            z
              .object({
                type: z.literal('equipment'),
                slot: z.enum(DAO_EQUIPMENT_SLOTS),
                weaponType: z.enum(DAO_WEAPON_TYPES).optional(),
                level: ForgingLevelSchema,
              })
              .strict(),
            z
              .object({
                type: z.literal('spirit-stones'),
                amount: z.number().int().min(1).max(1000000),
              })
              .strict(),
            z
              .object({
                type: z.literal('qi'),
                amount: z.number().int().min(1).max(300),
              })
              .strict(),
          ]),
        )
        .min(1)
        .max(40),
    })
    .strict();
  return DevGrantSchema;
}

export type DevGrant = z.infer<ReturnType<typeof createDevGrantSchema>>;
