import { REALM_VALUES } from '@daoyou/constants/realms';
import type { BreakthroughChallengeId } from '@daoyou/game-domain/combat/challenges';
import { z } from 'zod';
import { loadCombatDefinitions } from '../sects/asset-combat.js';
import skillData from './data/breakthrough-skills.json' with { type: 'json' };
import raw from './data/breakthrough.json' with { type: 'json' };

const definitions = loadCombatDefinitions(
  skillData,
  'combat/data/breakthrough-skills.json',
  'breakthrough',
);
export const BREAKTHROUGH_SKILLS = definitions.skills;
export const BREAKTHROUGH_STATUS_DEFS = definitions.statuses;

// 只给有助战的试炼首领追加，空席与独行仍走原轮转。
const surge = BREAKTHROUGH_SKILLS.find(({ id }) => id === 'breakthrough.surge');
if (!surge?.description) throw new Error('缺少众影劫潮或行动提示');
export const BREAKTHROUGH_SURGE = {
  skill: surge.id,
  hint: surge.description,
  every: 3,
  fromRound: 15,
  sealResistPerLevel: 3.5,
} as const;

const move = z
  .string()
  .refine(
    (id) =>
      id === 'attack' ||
      id === 'defend' ||
      BREAKTHROUGH_SKILLS.some(
        (skill) =>
          skill.id === id &&
          id !== BREAKTHROUGH_SURGE.skill &&
          !skill.tags?.includes('passive'),
      ),
    '未知破境招式',
  );
const passive = z
  .string()
  .refine(
    (id) =>
      BREAKTHROUGH_SKILLS.some(
        (skill) => skill.id === id && skill.tags?.includes('passive'),
      ),
    '未知破境被动',
  );

const challengeIds = [
  'foundation_qi',
  'core_condensation',
  'heart_demon_nascent',
  'tribulation_deity',
  'law_insight_void',
  'tribulation_body',
  'inner_demon_grand',
  'heavenly_tribulation_final',
] as const satisfies readonly BreakthroughChallengeId[];

// 固定在当前大境界圆满的预算；不随挑战者的装备、心法或灵兽上涨。
const challenge = z.strictObject({
  title: z.string().min(1),
  name: z.string().min(1),
  portrait: z.string().startsWith('icon:'),
  fromRealm: z.enum(REALM_VALUES),
  budget: z.strictObject({
    rounds: z.number().positive(),
    output: z.number().positive(),
  }),
  withoutClearMindMultiplier: z.number().min(1).optional(),
  turns: z.array(move).min(1),
  passives: z.array(passive),
});
export const BREAKTHROUGH_CHALLENGES = z
  .record(z.enum(challengeIds), challenge)
  .parse(raw);
