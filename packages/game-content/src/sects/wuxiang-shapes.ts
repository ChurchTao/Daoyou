import { z } from 'zod';

export const wxExpr = z.union([z.number().finite(), z.string().min(1)]);
export const wxId = z.string().regex(/^wuxiang\.[a-z0-9_.]+$/);

export const wxTargeting = z.strictObject({
  side: z.enum(['self', 'ally', 'enemy']),
  mode: z.enum(['fill', 'explicit']).optional(),
  count: wxExpr.optional(),
  maxSelected: z.literal(1).optional(),
});

export const wxEffect = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('spellHit'),
    coeff: z.number().positive(),
    power: wxExpr,
    hits: wxExpr.optional(),
    resultFactor: wxExpr.optional(),
    finalDamageAdd: wxExpr.optional(),
  }),
  z.strictObject({
    type: z.literal('rule'),
    rule: z.enum(['wuxiang.finish', 'wuxiang.ward', 'wuxiang.open_vessel', 'wuxiang.overload']),
  }),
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
  onTick: z.strictObject({ type: z.literal('dot'), hpPower: wxExpr }).optional(),
  maxStacks: z.number().int().positive().optional(),
  untilBattleEnd: z.literal(true).optional(),
  dispellable: z.literal(false).optional(),
});
