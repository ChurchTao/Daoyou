import { z } from 'zod';
import { duelKitIds } from './enemies/duel-arts.js';
import raw from './data/baixiao-examiner.json' with { type: 'json' };

export const BAIXIAO_EXAMINER = z
  .strictObject({
    name: z.string().min(1),
    portrait: z.string().startsWith('icon:'),
    budget: z.strictObject({
      rounds: z.number().positive(),
      output: z.number().positive(),
    }),
    kits: duelKitIds,
  })
  .parse(raw);
