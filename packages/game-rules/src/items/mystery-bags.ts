import {
  REALM_ORDER,
  REALM_VALUES,
  type RealmType,
} from '@daoyou/constants/realms';
import {
  BEASTMASTER_EXCLUSIVE_SKILL_IDS,
  STANDARD_SUPERIOR_BOOK_IDS,
} from '@daoyou/game-content/beasts';
import { formationManual } from '@daoyou/game-content/formations';
import { findItemDefinition } from '@daoyou/game-content/items';
import { BLUEPRINTS } from '@daoyou/game-content/items/equipment';
import { MYSTERY_BAG_REWARD_DATA } from '@daoyou/game-content/items/mystery-bags';
import { FormationIdSchema } from '@daoyou/game-domain/formations';
import {
  MYSTERY_BAG_IDS,
  MaterialFactsSchema,
  type ItemGrant,
  type MysteryBagId,
} from '@daoyou/game-domain/inventory';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { z } from 'zod';
import { formatFullGameNumber } from '../presentation/numbers.js';
import { RewardItemSchema, rewardDisplayItem } from '../rewards/items.js';

const TOTAL_CHANCE = 10_000;
const materialRank = z.enum(['玄品', '真品', '地品', '天品', '仙品', '神品']);
const chanceBps = z.number().int().min(1).max(TOTAL_CHANCE);
const quantity = z.number().int().min(1).max(99);
const spiritStones = z.number().int().min(1).max(99_990_000);
const realm = z.enum(REALM_VALUES);

function blueprintCandidates(minRealm: RealmType, maxRealm: RealmType) {
  const min = REALM_ORDER[minRealm];
  const max = REALM_ORDER[maxRealm];
  return BLUEPRINTS.filter(({ level }) => {
    const order = REALM_ORDER[getLevelRealmStage(level).realm];
    return order >= min && order <= max;
  });
}

const reward = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('spirit_stones'),
    chanceBps,
    quantity: spiritStones,
  }),
  z.strictObject({ type: z.literal('superior_book'), chanceBps, quantity }),
  z.strictObject({ type: z.literal('special_book'), chanceBps, quantity }),
  z.strictObject({ type: z.literal('formation_manual'), chanceBps }),
  z
    .strictObject({
      type: z.literal('blueprint'),
      chanceBps,
      quantity,
      minRealm: realm,
      maxRealm: realm,
    })
    .refine(
      ({ minRealm, maxRealm }) =>
        blueprintCandidates(minRealm, maxRealm).length > 0,
      { path: ['maxRealm'], message: '图纸境界范围内没有可抽取的图纸' },
    ),
  z.strictObject({
    type: z.literal('material'),
    chanceBps,
    quantity,
    rank: materialRank,
    materialType: z.literal('ore').optional(),
  }),
  z
    .strictObject({
      type: z.literal('item'),
      chanceBps,
      item: RewardItemSchema.refine(
        ({ definitionId }) =>
          findItemDefinition(definitionId)?.kind !== 'mystery_bag',
        '奖池不能包含神秘储物袋',
      ),
      maxQuantity: quantity.optional(),
    })
    .refine(
      ({ item, maxQuantity }) =>
        maxQuantity === undefined ||
        (maxQuantity >= item.quantity &&
          RewardItemSchema.safeParse({ ...item, quantity: maxQuantity })
            .success),
      { path: ['maxQuantity'], message: '道具数量上限无效' },
    ),
]);

const packSchema = z.strictObject({
  materialFallbacks: z.record(
    materialRank,
    MaterialFactsSchema.omit({ rank: true }).extend({ type: z.literal('ore') }),
  ),
  pools: z.record(
    z.enum(MYSTERY_BAG_IDS),
    z
      .array(reward)
      .min(1)
      .max(100)
      .superRefine((pool, ctx) => {
        if (
          pool.reduce((sum, entry) => sum + entry.chanceBps, 0) !== TOTAL_CHANCE
        )
          ctx.addIssue({
            code: 'custom',
            message: '各档奖池概率之和必须为 10000 基点',
          });
        const stoneQuantities = new Set<number>();
        for (const [index, entry] of pool.entries()) {
          if (entry.type !== 'spirit_stones') continue;
          if (stoneQuantities.has(entry.quantity))
            ctx.addIssue({
              code: 'custom',
              path: [index, 'quantity'],
              message: '灵石档位数量不能重复',
            });
          stoneQuantities.add(entry.quantity);
        }
      }),
  ),
});

export function loadMysteryBagRewards(input: unknown) {
  return packSchema.parse(input);
}

const rewards = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA);
type MysteryBagReward = z.infer<typeof reward>;

export function shouldAnnounceMysteryBagReward(
  reward: MysteryBagReward,
): boolean {
  // 按奖池条目的概率判断，避免二次随机选取具体图纸、灵印时稀释概率。
  return reward.type === 'spirit_stones'
    ? reward.quantity >= 5_000_000
    : reward.chanceBps <= 800;
}

export function rollMysteryBagReward(
  id: MysteryBagId,
  randomInt: (max: number) => number,
) {
  let roll = randomInt(TOTAL_CHANCE);
  for (const entry of rewards.pools[id]) {
    roll -= entry.chanceBps;
    if (roll < 0) return entry;
  }
  throw new Error('神秘储物袋抽奖值超出范围');
}

const specialBookIds = [...BEASTMASTER_EXCLUSIVE_SKILL_IDS].map(
  (id) => `book.${id}`,
);

export function rollMysteryBagItemGrant(
  entry: Exclude<MysteryBagReward, { type: 'material' | 'spirit_stones' }>,
  randomInt: (max: number) => number,
): ItemGrant {
  if (entry.type === 'formation_manual') {
    const ids = FormationIdSchema.options;
    return formationManual(ids[randomInt(ids.length)]!);
  }
  if (entry.type === 'superior_book' || entry.type === 'special_book') {
    const ids =
      entry.type === 'special_book'
        ? specialBookIds
        : STANDARD_SUPERIOR_BOOK_IDS;
    return {
      definitionId: ids[randomInt(ids.length)]!,
      quantity: entry.quantity,
    };
  }
  if (entry.type === 'blueprint') {
    const candidates = blueprintCandidates(entry.minRealm, entry.maxRealm);
    return {
      definitionId: candidates[randomInt(candidates.length)]!.id,
      quantity: entry.quantity,
    };
  }
  const min = entry.item.quantity;
  return {
    ...entry.item,
    quantity:
      entry.maxQuantity === undefined
        ? min
        : min + randomInt(entry.maxQuantity - min + 1),
  };
}

export function mysteryBagMaxSpiritStones(id: MysteryBagId): number {
  return rewards.pools[id].reduce(
    (max, entry) =>
      entry.type === 'spirit_stones' ? Math.max(max, entry.quantity) : max,
    0,
  );
}

export function mysteryBagFallbackMaterial(rank: z.infer<typeof materialRank>) {
  return { ...rewards.materialFallbacks[rank], rank };
}

export function formatMysteryBagSpiritStones(quantity: number): string {
  return quantity % 10_000 === 0
    ? `${quantity / 10_000}万`
    : formatFullGameNumber(quantity);
}

function describeReward(entry: MysteryBagReward): string {
  switch (entry.type) {
    case 'spirit_stones':
      return `灵石 × ${formatMysteryBagSpiritStones(entry.quantity)}`;
    case 'formation_manual':
      return '随机阵法秘籍 × 1';
    case 'superior_book':
      return `随机高级传承灵印 × ${entry.quantity}`;
    case 'special_book':
      return `特殊传承灵印 × ${entry.quantity}`;
    case 'blueprint': {
      const realms =
        entry.minRealm === entry.maxRealm
          ? entry.minRealm
          : `${entry.minRealm}–${entry.maxRealm}`;
      return `${realms}随机道装图纸 × ${entry.quantity}`;
    }
    case 'material':
      return `随机${entry.rank}${entry.materialType === 'ore' ? '矿石' : '材料'} × ${entry.quantity}`;
    case 'item': {
      const min = entry.item.quantity;
      const max = entry.maxQuantity ?? min;
      return `${rewardDisplayItem(entry.item).name} × ${min === max ? min : `${min}–${max}`}`;
    }
  }
}

export function mysteryBagChanceLabel(chanceBps: number) {
  if (chanceBps >= 3000) return '常见';
  if (chanceBps >= 1500) return '时见';
  if (chanceBps >= 1000) return '少见';
  if (chanceBps >= 300) return '罕见';
  return '极罕见';
}

export function describeMysteryBagRewards(id: MysteryBagId) {
  const pool = rewards.pools[id];
  if (id === 'mystery-bag.luxurious') {
    const quantities = pool
      .filter((entry) => entry.type === 'spirit_stones')
      .map((entry) => entry.quantity);
    const min = formatMysteryBagSpiritStones(Math.min(...quantities));
    const max = formatMysteryBagSpiritStones(Math.max(...quantities));
    return {
      kind: 'stones' as const,
      amount: min === max ? min : `${min}–${max}`,
    };
  }
  return {
    kind: 'pool' as const,
    entries: pool.map(
      (entry) =>
        ({
          label: describeReward(entry),
          chance: mysteryBagChanceLabel(entry.chanceBps),
        }) as const,
    ),
  };
}
