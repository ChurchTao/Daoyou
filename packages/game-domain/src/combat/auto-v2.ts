import { z } from 'zod';

export const AUTO_V2_LIMITS = {
  character: 20,
  beast: 10,
  groups: 3,
  conditions: 5,
  predicates: 5,
  priorities: 3,
} as const;
const id = z.string().trim().min(1).max(160);
const label = z.string().trim().min(1).max(20);
const natural = z.number().int().nonnegative().max(1_000_000_000);
const turn = natural.min(1);
function comparison(value = natural) {
  return z.discriminatedUnion('op', [
    z.strictObject({ op: z.enum(['lt', 'lte', 'eq', 'gte', 'gt']), value }),
    z
      .strictObject({ op: z.literal('between'), min: value, max: value })
      .refine((v) => v.min <= v.max, '区间下限不能超过上限'),
  ]);
}
const test = comparison();
const relation = z.enum([
  'self',
  'owner',
  'ownPet',
  'ally',
  'otherAlly',
  'enemy',
]);
const kind = z.enum(['player', 'pet', 'npc']);
const scope = z.strictObject({
  relation,
  kind: z.union([kind, z.enum(['any', 'nonPet'])]),
  life: z.enum(['standing', 'downed', 'dead', 'waiting', 'onField']),
});
const status = z.discriminatedUnion('by', [
  z.strictObject({
    by: z.literal('category'),
    category: z.enum([
      'seal',
      'control',
      'dot',
      'buff',
      'debuff',
      'immuneToSeal',
      'blocksRevive',
      'revival',
      'ice',
    ]),
  }),
  z.strictObject({ by: z.literal('kind'), kind: id }),
  z.strictObject({ by: z.literal('id'), statusId: id }),
]);
const source = z.enum(['self', 'owner', 'ownPet']).optional();
const predicate = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.enum(['hpRatio', 'mpRatio']),
    test: comparison(natural.max(100)),
  }),
  z.strictObject({ type: z.enum(['hp', 'mp', 'barrier']), test }),
  z.strictObject({ type: z.literal('resource'), resourceId: id, test }),
  z.strictObject({ type: z.literal('healingBlocked'), present: z.boolean() }),
  z
    .strictObject({
      type: z.literal('status'),
      status,
      source,
      present: z.boolean(),
      eligibleFor: id.optional(),
      stacks: test.optional(),
      remaining: test.optional(),
      permanent: z.boolean().optional(),
      iceAmount: test.optional(),
    })
    .refine(
      (p) =>
        p.present ||
        !(p.stacks || p.remaining || p.iceAmount || p.permanent !== undefined),
      '不存在的状态不能设阈值',
    )
    .refine((p) => !p.remaining || p.permanent !== true, '永久状态没有剩余回合')
    .refine(
      (p) =>
        !p.iceAmount ||
        (p.status.by === 'category' && p.status.category === 'ice'),
      '冰量仅适用于冰冻',
    ),
  z.strictObject({ type: z.literal('statusCount'), status, source, test }),
  z.strictObject({ type: z.literal('eligibleStatuses'), skillId: id, test }),
]);
// A ratio can lie between two integer percentages. Only reject an empty
// intersection, keeping open and closed endpoints distinct.
function compatibleRatios(predicates: z.infer<typeof predicate>[]) {
  for (const field of ['hpRatio', 'mpRatio'] as const) {
    let min = 0,
      max = 100;
    const excluded = new Set<number>();
    for (const p of predicates) {
      if (p.type !== field) continue;
      const t = p.test;
      if (t.op === 'between') {
        min = Math.max(min, t.min);
        max = Math.min(max, t.max);
      } else {
        if (t.op === 'lt' || t.op === 'gt') excluded.add(t.value);
        if (t.op === 'eq' || t.op === 'gte' || t.op === 'gt')
          min = Math.max(min, t.value);
        if (t.op === 'eq' || t.op === 'lte' || t.op === 'lt')
          max = Math.min(max, t.value);
      }
    }
    if (min > max || (min === max && excluded.has(min))) return false;
  }
  return true;
}
const where = z
  .array(predicate)
  .max(AUTO_V2_LIMITS.predicates)
  .refine(compatibleRatios, '同一目标的气血或法力比例条件冲突');
const eligibility = z.discriminatedUnion('type', [
  z.strictObject({ type: z.enum(['attack', 'protect']) }),
  z.strictObject({
    type: z.enum(['skill', 'heal', 'revive', 'changeStatuses']),
    skillId: id,
  }),
]);
const condition = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('round'), test: comparison(turn) }),
  z.strictObject({ type: z.literal('period'), start: turn, every: turn }),
  z.strictObject({ type: z.literal('battle'), mode: z.enum(['pve', 'pvp']) }),
  z.strictObject({ type: z.literal('canSummon'), expected: z.boolean() }),
  z.strictObject({
    type: z.literal('units'),
    scope,
    eligible: eligibility.optional(),
    where,
    quantifier: z.union([
      z.enum(['exists', 'none', 'all']),
      z.strictObject({ count: test }),
    ]),
  }),
  z.strictObject({
    type: z.literal('skill'),
    skillId: id,
    test: z.enum(['available', 'unavailable', 'hasTarget']),
  }),
  z.strictObject({
    type: z.literal('reserveMp'),
    skillId: id,
    afterSkillId: id.optional(),
    minimum: natural,
  }),
]);
const priority = z.discriminatedUnion('key', [
  z.strictObject({ key: z.literal('kindFirst'), kind }),
  z.strictObject({
    key: z.literal('relationFirst'),
    relation: relation.exclude(['ally', 'enemy']),
  }),
  z.strictObject({
    key: z.enum(['hpRatio', 'mpRatio']),
    direction: z.enum(['asc', 'desc']),
  }),
  z.strictObject({
    key: z.literal('statusFirst'),
    status,
    source,
    present: z.boolean(),
  }),
  z.strictObject({ key: z.literal('expiresFirst'), status, source }),
  z.strictObject({ key: z.literal('eligibleStatuses'), skillId: id }),
  z.strictObject({ key: z.literal('smart') }),
]);
const target = z.strictObject({
  reserveForRevive: id.optional(),
  scope,
  where,
  order: z
    .array(priority)
    .max(AUTO_V2_LIMITS.priorities)
    .refine(
      (keys) => new Set(keys.map((k) => k.key)).size === keys.length,
      '目标排序重复',
    ),
});
const action = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.enum(['attack', 'protect', 'defend', 'summonNext']),
  }),
  z.strictObject({ type: z.literal('skill'), skillId: id }),
  z.strictObject({
    type: z.literal('category'),
    category: z.enum(['spell', 'active', 'support']),
  }),
]);
export const AutoRuleV2Schema = z
  .strictObject({
    id,
    title: label.optional(),
    enabled: z.boolean(),
    action,
    target: target.optional(),
    when: z.union([
      z.strictObject({ always: z.literal(true) }),
      z.strictObject({
        any: z
          .array(
            z.strictObject({
              all: z.array(condition).min(1).max(AUTO_V2_LIMITS.conditions),
            }),
          )
          .min(1)
          .max(AUTO_V2_LIMITS.groups),
      }),
    ]),
  })
  .refine(
    (r) => !r.target || !['defend', 'summonNext'].includes(r.action.type),
    '防御和补召不能选择目标',
  );
const slots = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const fallback = z.union([
  z.strictObject({ type: z.literal('attack'), target: target.optional() }),
  z.strictObject({ type: z.enum(['defend', 'smart']) }),
]);
const permissions = z.record(id, z.enum(['allowed', 'namedOnly', 'forbidden']));
function rules(limit: number) {
  return z
    .array(AutoRuleV2Schema)
    .max(limit)
    .refine(
      (rows) => new Set(rows.map((r) => r.id)).size === rows.length,
      '规则 ID 重复',
    );
}
const character = z.strictObject({
  mode: z.enum(['sect', 'customFirst', 'custom']),
  rules: rules(AUTO_V2_LIMITS.character),
  permissions,
  fallback,
});
const beast = z.strictObject({
  mode: z.enum([
    'smart',
    'attack',
    'spell',
    'active',
    'support',
    'protectOwner',
    'defend',
    'custom',
  ]),
  rules: rules(AUTO_V2_LIMITS.beast),
  permissions,
  fallback,
});
export const AutoPlanV2Schema = z.strictObject({
  name: label,
  character,
  beasts: z.strictObject({ common: beast, byInstance: z.record(id, beast) }),
});
// Only portable policies belong in a share. Instance overrides stay on the recipient.
export const AutoShareSchema = z.strictObject({
  version: z.literal(1),
  sectId: id,
  pathId: id,
  name: label,
  character,
  common: beast,
});
export type AutoShare = z.infer<typeof AutoShareSchema>;
export function snapshotAutoPlan(
  sectId: string,
  pathId: string,
  plan: AutoPlanV2,
): AutoShare {
  return AutoShareSchema.parse({
    version: 1,
    sectId,
    pathId,
    name: plan.name,
    character: plan.character,
    common: plan.beasts.common,
  });
}
export function importAutoPlan(
  share: AutoShare,
  target: AutoPlanV2 | null,
): AutoPlanV2 {
  return AutoPlanV2Schema.parse({
    name: share.name,
    character: share.character,
    beasts: {
      common: share.common,
      byInstance: target?.beasts.byInstance ?? {},
    },
  });
}
const slot = AutoPlanV2Schema.nullable();
export const AutoBookV2Schema = z
  .strictObject({
    version: z.literal(2),
    revision: z.number().int().nonnegative(),
    activeSlot: slots.nullable(),
    slots: z.tuple([slot, slot, slot]),
  })
  .refine(
    (b) => b.activeSlot === null || b.slots[b.activeSlot] !== null,
    '不能启用空方案',
  );

export type AutoBookV2 = z.infer<typeof AutoBookV2Schema>;
export type AutoPlanV2 = z.infer<typeof AutoPlanV2Schema>;
export type AutoRuleV2 = z.infer<typeof AutoRuleV2Schema>;
export type AutoConditionV2 = z.infer<typeof condition>;
export type AutoPredicateV2 = z.infer<typeof predicate>;
export type AutoScopeV2 = z.infer<typeof scope>;
export type AutoStatusV2 = z.infer<typeof status>;
export type AutoNumberTestV2 = z.infer<typeof test>;
export type AutoTargetV2 = z.infer<typeof target>;

/** Per-owner battle snapshot. No active slot means the explicit sect policy. */
export const FrozenAutoV2Schema = z.strictObject({
  version: z.literal(2),
  pathId: id,
  plan: AutoPlanV2Schema.optional(),
});
export type FrozenAutoV2 = z.infer<typeof FrozenAutoV2Schema>;
export function freezeAutoV2(
  pathId: string,
  plan?: AutoPlanV2 | null,
): FrozenAutoV2 {
  return FrozenAutoV2Schema.parse({
    version: 2,
    pathId,
    ...(plan && { plan }),
  });
}
