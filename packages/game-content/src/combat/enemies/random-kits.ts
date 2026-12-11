import { SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import type { SkillDef } from '@daoyou/combat-core/types';
import { z } from 'zod';
import { BEAST_SKILLS } from '../../beasts/content.js';
import panelHealing from './data/panel-healing.v1.json' with { type: 'json' };
import randomKits from './data/random-kits.v1.json' with { type: 'json' };
import staggeredOffense from './data/staggered-offense.v1.json' with { type: 'json' };

const activeSkill = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9.-]*$/),
  name: z.string().min(1),
  tags: z.array(z.enum(SkillTag)).min(1),
  targeting: z.strictObject({
    side: z.enum(TargetSide),
    count: z.number().int().min(1).max(8).optional(),
  }),
  effects: z
    .array(
      z.discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('strike'),
          kind: z.enum(['physical', 'spell']),
          coeff: z.number().positive(),
        }),
        z.strictObject({
          type: z.enum(['heal', 'damageMp']),
          power: z.union([z.number().positive(), z.string().min(1)]),
        }),
      ]),
    )
    .min(1),
});

export const RANDOM_ENEMY_KITS = randomKits;
const sharedPassiveIds = new Set(
  randomKits.flatMap(({ passives }) => passives ?? []),
);
export const RANDOM_ENEMY_PASSIVES = BEAST_SKILLS.filter(({ id }) =>
  sharedPassiveIds.has(id),
);
export const PANEL_HEALING_KITS = panelHealing.kits;
export const PANEL_HEALING_SKILLS: SkillDef[] = z
  .array(activeSkill)
  .parse(panelHealing.skills);
export const STAGGERED_OFFENSE_KITS = staggeredOffense.kits;
export const STAGGERED_OFFENSE_SKILLS: SkillDef[] = z
  .array(activeSkill)
  .parse(staggeredOffense.skills);
