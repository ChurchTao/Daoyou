import {
  AutoPlanV2Schema,
  AutoStrategySlotIndexSchema as slot,
  type AutoBookV2,
  type AutoShare,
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
const code = z
  .string()
  .trim()
  .max(20)
  .toUpperCase()
  .regex(/^DY-?[A-Z2-9]{4}-?[A-Z2-9]{4}$/)
  .transform((value) =>
    value.replaceAll('-', '').replace(/^DY(.{4})(.{4})$/, 'DY-$1-$2'),
  );
export const AutoShareRequestSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), ...base, slot }),
  z.strictObject({ op: z.literal('preview'), ...base, code }),
  z.strictObject({ op: z.literal('list') }),
  z.strictObject({ op: z.literal('revoke'), code }),
]);
export type AutoShareRequest = z.infer<typeof AutoShareRequestSchema>;
export type AutoSharePreview = {
  name: string;
  sectName: string;
  pathName: string;
  characterRules: number;
  commonRules: number;
  issues: string[];
  snapshot?: AutoShare;
};
export type AutoShareResults = {
  create: { code: string };
  preview: AutoSharePreview;
  list: { code: string; name: string; createdAt: string }[];
  revoke: { code: string };
};
export type AutoSettings<Catalog> = {
  sectId: string;
  sectName: string;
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
