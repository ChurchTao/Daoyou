import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { SkillTag, StatusCategory, StatusTick, TargetMode, TargetSide, TickKind, UnitKind } from '@daoyou/combat-core/enums';
import { z } from 'zod';

export const ydId = z.string().regex(/^youdu\.[a-z][a-z0-9_.]*$/);
export const ydExpr = z.union([z.number().finite(), z.string().min(1).max(300)]);
export const ydTargeting = z.strictObject({
  side: z.enum(TargetSide), mode: z.enum(TargetMode).optional(), count: ydExpr.optional(),
  maxSelected: z.literal(1).optional(), fillPriority: z.literal('speed').optional(),
  fillWithoutStatusKind: ydId.optional(),
  requireKind: z.enum(UnitKind).optional(), excludeSelf: z.literal(true).optional(),
  excludeStatusKinds: z.array(ydId).optional(),
});
export const ydEffect = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('rule'),
    rule: z.enum(['youdu.edict', 'youdu.wither', 'youdu.siphon', 'youdu.insight', 'youdu.stealth',
      'youdu.dispel', 'youdu.soul_seal', 'youdu.soul_chase', 'youdu.sacrifice']),
    dealsDirectDamage: z.literal(true).optional(),
  }),
  z.strictObject({ type: z.literal('fixedHit'), power: ydExpr }),
  z.strictObject({ type: z.literal('applyStatus'), statusId: ydId, duration: ydExpr }),
]);
export const ydStatus = z.strictObject({
  id: ydId, name: z.string().min(1), kind: ydId, category: z.enum(StatusCategory),
  description: z.string().min(1), expireSameRound: z.literal(true).optional(),
  keepLongestDuration: z.literal(true).optional(), priority: ydExpr.optional(),
  dispellable: z.literal(false).optional(), persistWhenDowned: z.literal(true).optional(),
  blocksRevive: z.literal(true).optional(), extendable: z.literal(false).optional(),
  untargetable: z.literal(true).optional(), revealStealth: z.literal(true).optional(),
  snapshotModifiers: z.literal(true).optional(),
  modifiers: z.array(z.strictObject({ sealResistanceAdd: ydExpr })).optional(),
  attrMods: z.partialRecord(z.enum(ATTR_NAMES), ydExpr).optional(),
  maxStacks: z.literal(5).optional(), untilBattleEnd: z.literal(true).optional(),
  selfRestriction: z.literal('rest').optional(), consumeOnSkippedAction: z.literal(true).optional(),
  ticks: z.literal(StatusTick.RoundEnd).optional(),
  onTick: z.strictObject({
    type: z.literal(TickKind.Dot), hpPower: ydExpr, mpPower: ydExpr, snapshot: z.literal(true), affectsBarriers: z.literal(true),
  }).optional(),
});
export const ydPatch = z.discriminatedUnion('operation', [
  z.strictObject({ skillId: ydId, operation: z.literal('setTargetCount'), value: ydExpr }),
  z.strictObject({ skillId: ydId, operation: z.literal('setCostMp'), value: ydExpr }),
  z.strictObject({ skillId: ydId, operation: z.literal('setTags'), value: z.array(z.enum(SkillTag)).min(1) }),
  z.strictObject({ skillId: ydId, operation: z.literal('setDescription'), value: z.string().min(1).max(300) }),
]);
