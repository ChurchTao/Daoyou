import { z } from 'zod';
import type { SkillEffect } from '@daoyou/combat-core/types';
import { configuredEffect, modifyStatusDuration, randomDuration, resourceQueueChange } from './combat-effect-shapes.js';

export const wxExpr = z.union([z.number().finite(), z.string().min(1)]);
export const wxId = z.string().regex(/^wuxiang\.[a-z0-9_.]+$/);

export const wxTargeting = z.strictObject({
  side: z.enum(['self', 'ally', 'enemy']),
  mode: z.enum(['fill', 'explicit']).optional(),
  count: wxExpr.optional(),
  maxSelected: z.literal(1).optional(),
});

export const wxEffect: z.ZodType<SkillEffect> = z.union([
  resourceQueueChange,
  configuredEffect,
  modifyStatusDuration,
  randomDuration,
]);

export const wxStatus = z.strictObject({
  id: wxId,
  kind: wxId,
  name: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(['buff', 'control', 'dot']),
  expireSameRound: z.literal(true).optional(),
  extendable: z.literal(false).optional(),
  isSeal: z.literal(true).optional(),
  sealScope: z.literal('all').optional(),
  consumeOnSkippedAction: z.literal(true).optional(),
  ticks: z.literal('roundEnd').optional(),
  maxStacks: z.number().int().positive().optional(),
  untilBattleEnd: z.literal(true).optional(),
  dispellable: z.literal(false).optional(),
});
