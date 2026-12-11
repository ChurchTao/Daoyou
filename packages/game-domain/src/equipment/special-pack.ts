import { z } from 'zod';
import { DAO_EQUIPMENT_SLOTS } from './types.js';

const ratio = z.number().min(0).max(1).multipleOf(0.000001);
const positive = z.number().positive().max(1_000_000).multipleOf(0.000001);
const text = z.string().trim().min(1);
const slots = z.array(z.enum(DAO_EQUIPMENT_SLOTS)).min(1).optional();
const essenceEffect = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('panelAdd'),
    attribute: z.enum([
      'physicalAtk',
      'physicalDef',
      'magicAtk',
      'magicDef',
      'maxHp',
      'maxMp',
      'healPower',
      'speed',
      'hit',
      'dodge',
      'critRate',
      'spellCritRate',
      'physicalFuryRate',
      'sealHit',
      'sealResist',
    ]),
    value: z.number().min(-1_000_000).max(1_000_000),
  }),
  z.strictObject({
    type: z.literal('requiredStageOffset'),
    value: z.number().int().min(-1).max(0),
  }),
  z.strictObject({
    type: z.literal('rageGain'),
    factor: z.number().min(1).max(100).multipleOf(0.000001),
  }),
  z.strictObject({ type: z.literal('rageCost'), factor: ratio.positive() }),
  z.strictObject({
    type: z.literal('sealChance'),
    side: z.enum(['hit', 'resist']),
    value: ratio,
  }),
  z.strictObject({
    type: z.literal('antiCrit'),
    kind: z.enum(['physical', 'spell']),
    value: ratio,
  }),
  z.strictObject({
    type: z.literal('defenseIgnore'),
    kind: z.enum(['physical', 'spell']),
    value: ratio,
  }),
  z.strictObject({ type: z.literal('mpWaiver'), chance: ratio }),
  z.strictObject({ type: z.literal('regeneration'), levelRatio: ratio }),
  z.strictObject({
    type: z.literal('revival'),
    chance: ratio,
    hpRatio: ratio.positive(),
  }),
  z.strictObject({ type: z.literal('attackMpRestore'), ratio: ratio.positive() }),
  z.strictObject({
    type: z.literal('attackFollowUp'),
    chance: ratio,
    factor: ratio.positive(),
  }),
  z.strictObject({ type: z.literal('roundStartCleanse'), chance: ratio }),
  z.strictObject({ type: z.literal('sealMissRage'), amount: positive.int() }),
  z.strictObject({
    type: z.literal('lowHpTaken'),
    threshold: ratio.positive(),
    reduction: ratio.positive(),
  }),
  z.strictObject({ type: z.literal('barrierGain'), factor: ratio.positive() }),
  z.strictObject({ type: z.literal('mpRegen'), maxRatio: ratio.positive() }),
  z.strictObject({ type: z.literal('healDealt'), factor: ratio.positive() }),
  z.strictObject({ type: z.literal('allyHealEcho'), ratio: ratio.positive() }),
  z.strictObject({ type: z.literal('defendRage'), amount: positive.int() }),
  z.strictObject({ type: z.literal('artRageRefund'), ratio: ratio.positive() }),
  z.strictObject({ type: z.literal('openingRage'), amount: positive.int() }),
  z.strictObject({ type: z.literal('primarySpeedDamage'), factor: ratio.positive() }),
  z.strictObject({ type: z.literal('dodgeChance'), value: ratio.positive() }),
  z.strictObject({
    type: z.literal('firstLowHpSpeed'),
    threshold: ratio.positive(),
    factor: ratio.positive(),
    duration: z.number().int().min(1).max(99),
  }),
]);
export const EquipmentSpecialPackShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(2),
  contentRevision: z.number().int().positive(),
  essences: z
    .array(
      z.strictObject({
        id: z.string().regex(/^dao_equipment\.essence\.[a-z][a-z0-9_]*$/),
        name: text,
        description: text,
        allowedSlots: slots,
        stackPolicy: z.enum(['stack', 'unique', 'highest']),
        conflictGroup: text.optional(),
        effect: essenceEffect,
      }),
    )
    .min(1),
  arts: z
    .array(
      z.strictObject({
        id: z.string().regex(/^dao_equipment\.art\.[a-z][a-z0-9_]*$/),
        name: text,
        allowedSlots: slots,
        skillId: z.string().regex(/^dao_equipment\.skill\.[a-z][a-z0-9_]*$/),
        description: text,
        rageCost: z.number().int().min(0).max(1_000_000),
        combat: z.record(z.string(), z.unknown()),
        statuses: z.array(z.record(z.string(), z.unknown())).optional(),
      }),
    )
    .min(1),
  rageResource: z.strictObject({
    name: text,
    initial: z.number().int().nonnegative(),
    maximum: positive.int(),
  }),
  rageGain: z.strictObject({
    damagePercentScale: positive,
  }),
});

export const EquipmentSpecialPackSchema = EquipmentSpecialPackShape.superRefine(
  (pack, ctx) => {
    const ids = new Set<string>();
    const uniqueId = (id: string, path: (string | number)[]) => {
      if (ids.has(id))
        ctx.addIssue({ code: 'custom', path, message: `ID 重复：${id}` });
      ids.add(id);
    };
    for (const group of ['essences', 'arts'] as const)
      pack[group].forEach((entry, i) => {
        uniqueId(entry.id, [group, i, 'id']);
        if (
          entry.allowedSlots &&
          new Set(entry.allowedSlots).size !== entry.allowedSlots.length
        )
          ctx.addIssue({
            code: 'custom',
            path: [group, i, 'allowedSlots'],
            message: '部位不得重复',
          });
      });
    pack.arts.forEach((art, i) => {
      uniqueId(art.skillId, ['arts', i, 'skillId']);
      art.statuses?.forEach((status, j) => {
        if (typeof status.id === 'string') uniqueId(status.id, ['arts', i, 'statuses', j, 'id']);
      });
    });
    if (pack.rageResource.initial > pack.rageResource.maximum)
      ctx.addIssue({
        code: 'custom',
        path: ['rageResource', 'initial'],
        message: '初始战意不得超过上限',
      });
  },
);

export type EquipmentSpecialPack = z.infer<typeof EquipmentSpecialPackShape>;

export function loadEquipmentSpecialPack(data: unknown) {
  const result = EquipmentSpecialPackSchema.safeParse(data);
  if (result.success) return result.data;
  throw new Error(
    result.error.issues
      .map((issue) => {
        let entry: unknown = data;
        for (const key of issue.path.slice(0, 2))
          entry =
            entry && typeof entry === 'object'
              ? Reflect.get(entry, key)
              : undefined;
        const id =
          entry && typeof entry === 'object' && 'id' in entry
            ? ` [${String(entry.id)}]`
            : '';
        return `equipment-special.json${id} ${issue.path.join('.')}: ${issue.message}`;
      })
      .join('\n'),
  );
}
