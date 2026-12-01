import type { Attributes } from '@daoyou/game-domain/character';
import type { CharacterPanelV1 } from '@daoyou/game-domain/combat';
import { z } from 'zod';

export const AttributeAllocationSchema = z
  .object({
    attribute_model_version: z.literal(2),
    vitality: z.number().int().min(0).default(0),
    strength: z.number().int().min(0).default(0),
    spirit: z.number().int().min(0).default(0),
    endurance: z.number().int().min(0).default(0),
    speed: z.number().int().min(0).default(0),
    willpower: z.number().int().min(0).default(0),
  })
  .strict();

export type AttributeAllocationRequest = z.infer<
  typeof AttributeAllocationSchema
>;
export interface AttributePreviewData {
  current: CharacterPanelV1;
  preview: CharacterPanelV1;
}

const storedPoints = z.int().min(0).max(2_147_483_647);
export const AttributePlanSlotSchema = z.int().positive().max(2_147_483_647);
export const AttributePlanPointsSchema = z.strictObject({
  vitality: storedPoints,
  strength: storedPoints,
  spirit: storedPoints,
  endurance: storedPoints,
  speed: storedPoints,
  willpower: storedPoints,
});

export const AttributePlanBasisSchema = z.strictObject({
  cultivatorId: z.uuid(),
  profileVersion: z.int().nonnegative(),
});
export type AttributePlanBasis = z.infer<typeof AttributePlanBasisSchema>;

export const AttributeAllocateCommandSchema = AttributeAllocationSchema.extend({
  attributeBasis: AttributePlanBasisSchema.optional(),
});
export type AttributeAllocateCommand = z.infer<
  typeof AttributeAllocateCommandSchema
>;
export const AttributeResetCommandSchema = z.strictObject({
  attributeBasis: AttributePlanBasisSchema.optional(),
});

export const AttributePlanPreviewSchema = z.strictObject({
  slot: AttributePlanSlotSchema,
});
const planMutationFields = {
  slot: AttributePlanSlotSchema,
  attributeBasis: AttributePlanBasisSchema,
  requestId: z.uuid(),
};
export const AttributePlanCreateSchema = z.strictObject({
  ...planMutationFields,
  points: AttributePlanPointsSchema,
});
export const AttributePlanActivateSchema = z.strictObject(planMutationFields);
export type AttributePlanCreateRequest = z.infer<
  typeof AttributePlanCreateSchema
>;
export type AttributePlanActivateRequest = z.infer<
  typeof AttributePlanActivateSchema
>;

export interface AttributePlanEntry {
  slot: number;
  points: Attributes;
}

export interface AttributePlansData {
  basis: AttributePlanBasis;
  slotLimit: number;
  activeSlot: number;
  totalPoints: number;
  plans: AttributePlanEntry[];
}

export interface AttributePlanPreviewData {
  basis: AttributePlanBasis;
  activeSlot: number;
  slot: number;
  nextAttributes: Attributes;
  unallocatedPoints: number;
}
