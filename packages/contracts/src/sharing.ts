import { z } from 'zod';
import type { ApiSuccess } from './http.js';

const portrait = z.strictObject({
  template: z.literal('cultivator_portrait_v1'),
  includeProfile: z.literal(true).optional(),
});
const aptitude = z.strictObject({
  template: z.literal('beast_aptitude_v1'),
  beastId: z.uuid(),
});

export const ShareSelectionSchema = z.discriminatedUnion('template', [
  portrait,
  aptitude,
]);
const version = { previewVersion: z.string().regex(/^[0-9a-f]{64}$/) };
export const CreateShareSchema = z.discriminatedUnion('template', [
  portrait.extend(version),
  aptitude.extend(version),
]);

const label = z.string().min(1).max(100);
const companion = z.strictObject({
  speciesId: label,
  speciesName: label,
  name: label,
  isMutant: z.boolean(),
});
const points = z.int().nonnegative();
const characterDisplay = z.strictObject({
  name: label,
  title: label.optional(),
  roots: z.array(label).min(1).optional(),
  rootStrengths: z
    .array(z.strictObject({ element: label, strength: points }))
    .optional(),
  fates: z
    .array(z.strictObject({ name: label, quality: label.optional() }))
    .optional(),
  origin: label.optional(),
  personality: z.string().min(1).max(2000).optional(),
  background: z.string().min(1).max(8000).optional(),
  realm: label,
  realmStage: label,
  cultivationDays: z.int().positive().optional(),
  sect: z
    .strictObject({ id: label.optional(), name: label, path: label.optional() })
    .optional(),
  avatar: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('custom'), avatarId: z.uuid() }),
    z.strictObject({
      type: z.literal('default'),
      gender: z.enum(['男', '女']),
    }),
  ]),
});
const beastDisplay = companion.extend({
  identity: z.enum(['野生', '宝宝', '变异']).optional(),
  level: points,
  growth: z.string().regex(/^[0-9][.][0-9]{3}$/),
  aptitudes: z.strictObject({
    attack: points,
    defense: points,
    health: points,
    mana: points,
    speed: points,
  }),
  skills: z.array(z.strictObject({ id: label, name: label })),
  ownerName: label,
});

const character = z.strictObject({
  template: portrait.shape.template,
  display: characterDisplay,
});
const beast = z.strictObject({
  template: aptitude.shape.template,
  display: beastDisplay,
});
export const ShareContentSchema = z.discriminatedUnion('template', [
  character,
  beast,
]);
const metadata = { schemaVersion: z.literal(1), createdAt: z.iso.datetime() };
export const ShareSnapshotSchema = z.discriminatedUnion('template', [
  character.extend(metadata),
  beast.extend(metadata),
]);

export type ShareSelection = z.infer<typeof ShareSelectionSchema>;
export type CreateShareInput = z.infer<typeof CreateShareSchema>;
export type ShareContent = z.infer<typeof ShareContentSchema>;
export type ShareSnapshot = z.infer<typeof ShareSnapshotSchema>;
export type SharePreviewResponse = ApiSuccess<{
  content: ShareContent;
  previewVersion: string;
}>;
export type CreateShareResponse = ApiSuccess<{
  token: string;
  snapshot: ShareSnapshot;
  created: boolean;
}>;

// Parsing fixes the order at every object level and excludes non-public metadata.
export function serializeShareContent(content: ShareContent): string {
  return JSON.stringify(
    ShareContentSchema.parse({
      template: content.template,
      display: content.display,
    }),
  );
}
