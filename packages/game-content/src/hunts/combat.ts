import { enemyActionSchema, type EnemyAction } from '@daoyou/game-domain/combat/enemies';
import type { HuntBossId } from '@daoyou/game-domain/hunts';
import { z } from 'zod';
import { loadCombatDefinitions, validateCombatContent } from '../sects/asset-combat.js';
import skillData from './data/hunt-combat.json' with { type: 'json' };
import actionData from './data/hunt-actions.json' with { type: 'json' };
import formationData from './data/hunt-formations.json' with { type: 'json' };

const definitions = loadCombatDefinitions(skillData, 'hunts/data/hunt-combat.json', 'hunt');
export const HUNT_SKILLS = definitions.skills;
export const HUNT_STATUSES = definitions.statuses;

type HuntActionId = keyof typeof actionData;
export const HUNT_ACTIONS = validateCombatContent(z.record(z.string(), z.array(enemyActionSchema).min(1)),
  actionData, 'hunts/data/hunt-actions.json') as Record<HuntActionId, EnemyAction[]>;
const actionId = z.enum(Object.keys(actionData) as HuntActionId[]);
const scale = z.number().positive();
const text = z.string().min(1);
const formation = z.strictObject({
  bossActions: actionId.optional(),
  eliteActions: actionId.optional(),
  bossScale: z.strictObject({ maxHp: scale.optional(), physicalDef: scale.optional(), magicDef: scale.optional(), speed: scale.optional() }).optional(),
  dodgeAboveHitPerLevel: z.number().nonnegative().optional(),
  elite: text,
  minions: z.tuple([text, text]),
  icons: z.strictObject({ elite: text, minions: z.tuple([text, text]) }).optional(),
});
const bossId = z.enum(Object.keys(formationData) as HuntBossId[]);
export const formations = validateCombatContent(z.record(bossId, formation), formationData, 'hunts/data/hunt-formations.json');
export const HUNT_ENEMY_COUNT = 8;
