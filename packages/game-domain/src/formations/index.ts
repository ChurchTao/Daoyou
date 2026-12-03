import { z } from 'zod';

export const FormationIdSchema = z.enum([
  'gaitian',
  'jiugong',
  'xunfeng',
  'sixiang',
  'qixing',
  'zhuixing',
  'yanxing',
  'xuanwu',
  'liuhua',
  'wulei',
]);
export type FormationId = z.infer<typeof FormationIdSchema>;
export const FORMATION_MANUAL_ID = 'formation-manual.v1';
export const FormationManualFactsSchema = z.strictObject({
  formationId: FormationIdSchema,
});

const distinct = (ids: string[]) => new Set(ids).size === ids.length;
export const FormationSeatsSchema = z
  .array(z.uuid())
  .length(4)
  .refine(distinct);
export const FormationSelectionSchema = z.strictObject({
  formationId: FormationIdSchema.nullable(),
  seats: FormationSeatsSchema,
});
export type FormationSelection = z.infer<typeof FormationSelectionSchema>;

const bps = z.number().int().min(-1000).max(1000);
export const FormationEffectsSchema = z.strictObject({
  physicalDamage: bps.optional(),
  spellDamage: bps.optional(),
  physicalTaken: bps.optional(),
  spellTaken: bps.optional(),
  speed: bps.optional(),
  healPower: bps.optional(),
  sealTaken: bps.optional(),
});
export type FormationEffects = z.infer<typeof FormationEffectsSchema>;
export type FormationSeat = { name: string; effects: FormationEffects };
export const FormationSnapshotSchema = z.strictObject({
  version: z.literal(1),
  id: FormationIdSchema,
  name: z.string().min(1),
  seats: z
    .array(
      z.strictObject({
        cultivatorId: z.uuid(),
        name: z.string().min(1),
        effects: FormationEffectsSchema,
      }),
    )
    .length(4)
    .refine((seats) => distinct(seats.map((seat) => seat.cultivatorId))),
});
export type FormationSnapshot = z.infer<typeof FormationSnapshotSchema>;
