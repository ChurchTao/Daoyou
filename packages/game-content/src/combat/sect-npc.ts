import { enemyTacticsSchema } from '@daoyou/game-domain/combat/enemies';
import { z } from 'zod';
import { duelKitIds } from './enemies/duel-arts.js';
import raw from './data/sect-npc.json' with { type: 'json' };

const template = z.strictObject({
  name: z.string().min(1),
  icon: z.string().startsWith('icon:'),
  isCharacter: z.union([z.literal(0), z.literal(1)]),
  budget: z.strictObject({
    rounds: z.number().positive(),
    output: z.number().positive(),
  }),
  kits: duelKitIds,
  tactics: enemyTacticsSchema,
});
const pack = z
  .strictObject({
    templates: z.record(
      z.enum([
        'mine_patrol',
        'elder_trial',
        'weekly_tournament',
        'weekly_bounty_battle',
      ]),
      template,
    ),
    difficulty: z.record(
      z.enum(['easy', 'normal', 'hard', 'elite']),
      z.number().positive(),
    ),
  })
  .parse(raw);

export const SECT_NPC_TEMPLATES = pack.templates;
export const SECT_TASK_ENEMY_DIFFICULTY_SCALE = pack.difficulty;
