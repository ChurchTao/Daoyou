import {
  MYSTERY_BAG_IDS,
  type ItemDefinition,
  type MysteryBagId,
} from '@daoyou/game-domain/inventory';

export { default as MYSTERY_BAG_REWARD_DATA } from './data/mystery-bags.json' with { type: 'json' };

const tiers = {
  'mystery-bag.common': {
    bagType: '普通',
    description: '粗麻袋口缠了两圈绳，绳下压着一张朱砂写就的黄符。',
    price: 120_000,
    purchaseMarkupPercent: 15,
    color: '凡品',
  },
  'mystery-bag.fine': {
    bagType: '阵法师',
    description: '青布上绣着几缕流云，袋口系一枚玉环，穿环的绳结首尾相扣。',
    price: 1_100_000,
    purchaseMarkupPercent: 25,
    color: '地品',
  },
  'mystery-bag.luxurious': {
    bagType: '华贵',
    description: '朱红锦缎上盘着金线，袋口垂下一对金穗。稍一掂动，袋里便响起玉石相碰的清音。',
    price: 1_200_000,
    purchaseMarkupPercent: 15,
    color: '神品',
  },
  'mystery-bag.beastmaster': {
    bagType: '御兽师',
    description: '深青兽皮上留着三道浅白爪痕，两颗磨得发亮的兽牙系在袋口。',
    price: 1_000_000,
    purchaseMarkupPercent: 25,
    color: '天品',
  },
  'mystery-bag.artificer': {
    bagType: '炼器师',
    description: '赤布袋上绣着一簇金红炉火，束口的黑绳穿过铜环，环上还沾着一点炉灰。',
    price: 1_500_000,
    purchaseMarkupPercent: 25,
    color: '仙品',
  },
} as const satisfies Record<
  MysteryBagId,
  {
    description: string;
    bagType: string;
    price: number;
    purchaseMarkupPercent: number;
    color: string;
  }
>;

export const MYSTERY_BAGS = MYSTERY_BAG_IDS.map(
  (id) =>
    ({
      id,
      ...tiers[id],
      name: '神秘储物袋',
      kind: 'mystery_bag',
      stackLimit: 99,
    }) as const satisfies ItemDefinition,
);

export function findMysteryBag(id: string) {
  return MYSTERY_BAGS.find((bag) => bag.id === id);
}
