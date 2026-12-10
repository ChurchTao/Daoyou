import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { StatusCategory, TargetMode, TargetSide } from '@daoyou/combat-core/enums';
import { z } from 'zod';

export const wqId = z.string().regex(/^wanqiao\.[a-z][a-z0-9_.]*$/);
export const wqExpr = z.union([z.number().finite(), z.string().min(1).max(2000)]);
export const wqTargeting = z.strictObject({
  side: z.enum(TargetSide),
  mode: z.enum(TargetMode).optional(),
  count: z.number().int().positive().optional(),
  maxSelected: z.literal(1).optional(),
  excludeSelf: z.literal(true).optional(),
  extraCount: z.literal(1).optional(),
  extraChance: wqExpr.optional(),
  extraWhenAffordable: z.literal(true).optional(),
});
export const wqStatus = z.strictObject({
  id: wqId,
  kind: wqId,
  name: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(StatusCategory),
  dispellable: z.literal(false).optional(),
  persistWhenDowned: z.literal(true).optional(),
  untilBattleEnd: z.literal(true).optional(),
  expireSameRound: z.literal(true).optional(),
  uniqueTargetPerSource: z.literal(true).optional(),
  extendable: z.literal(false).optional(),
  maxStacks: z.number().int().min(2).max(5).optional(),
  attrMods: z.partialRecord(z.enum(ATTR_NAMES), z.literal('skillLevel')).optional(),
  selfRestriction: z.literal('rest').optional(),
  consumeOnSkippedAction: z.literal(true).optional(),
});
