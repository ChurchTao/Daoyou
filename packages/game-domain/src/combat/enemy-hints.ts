import { z } from 'zod';

export const enemyTraitHintSchema = z.strictObject({
  advantage: z.string().trim().min(1).max(80),
  weakness: z.string().trim().min(1).max(80),
});

export const enemyCombatHintsSchema = z.strictObject({
  traits: z
    .array(
      enemyTraitHintSchema.extend({ name: z.string().trim().min(1).max(80) }),
    )
    .max(3),
  actions: z.array(z.string().trim().min(1).max(80)).max(3),
});

export type EnemyCombatHints = z.infer<typeof enemyCombatHintsSchema>;
