import {
  AutoPlanV2Schema,
  AutoStrategySlotIndexSchema as slot,
  type AutoBookV2,
} from '@daoyou/game-domain/combat/auto';
import { z } from 'zod';

export const CombatAutoRequestSchema = z
  .object({
    type: z.literal('AUTO'),
    round: z.number().int().positive(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();

const base = {
  pathId: z.string().trim().min(1).max(160),
  expectedRevision: z.number().int().nonnegative(),
};
export const AutoSaveSchema = z.discriminatedUnion('op', [
  z.strictObject({
    ...base,
    op: z.literal('saveAndActivate'),
    slot,
    plan: AutoPlanV2Schema,
  }),
  z.strictObject({ ...base, op: z.literal('activate'), slot }),
]);
export const AutoResetSchema = z.discriminatedUnion('op', [
  z.strictObject({ ...base, op: z.literal('removeSlot'), slot }),
  z.strictObject({ ...base, op: z.literal('useDefault') }),
]);
export type AutoMutation =
  z.infer<typeof AutoSaveSchema> | z.infer<typeof AutoResetSchema>;
export type AutoDecision = {
  battleId: string;
  round: number;
  entries: {
    name: string;
    action: string;
    targets: string[];
    matched?: string;
    fallback?: string;
    skipped: { rule: string; reason: string }[];
  }[];
};
export type AutoSettings<Catalog> = {
  pathId: string;
  pathName: string;
  book: AutoBookV2;
  character: Catalog;
  common: Catalog;
  resources: { id: string; name: string }[];
  beasts: {
    id: string;
    name: string;
    level: number;
    speciesId: string;
    isMutant?: boolean;
    carried: boolean;
    lead: boolean;
    catalog: Catalog;
  }[];
};
