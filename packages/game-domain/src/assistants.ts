import { z } from 'zod';

export const ASSISTANT_ROLES = [
  'physical',
  'magical',
  'healer',
  'control',
  'support',
  'defender',
] as const;
export const assistantId = z.string().regex(/^assistant\.[a-z][a-z0-9_]*$/);
const seat = assistantId.nullable();
export const AssistantPresetSchema = z.strictObject({
  name: z.string().trim().min(1).max(12),
  slots: z.tuple([seat, seat, seat]),
});
export const AssistantIndexSchema = z.int().min(0).max(2);
export const AssistantBookSchema = z.strictObject({
  revision: z.int().nonnegative(),
  active: AssistantIndexSchema,
  presets: z.tuple([
    AssistantPresetSchema,
    AssistantPresetSchema,
    AssistantPresetSchema,
  ]),
});
export type AssistantBook = z.infer<typeof AssistantBookSchema>;
export type AssistantPreset = z.infer<typeof AssistantPresetSchema>;
export function emptyAssistantBook(): AssistantBook {
  return AssistantBookSchema.parse({
    revision: 0,
    active: 0,
    presets: ['一', '二', '三'].map((n) => ({
      name: `阵容${n}`,
      slots: [null, null, null],
    })),
  });
}

/** 本次独行或确认本场有效席位。 */
export const AssistantSelectionSchema = z.union([
  z.literal('solo'),
  z.strictObject({
    slots: AssistantPresetSchema.shape.slots,
  }),
]);
export type AssistantSelection = z.infer<typeof AssistantSelectionSchema>;
