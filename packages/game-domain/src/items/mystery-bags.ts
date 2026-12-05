export const MYSTERY_BAG_IDS = [
  'mystery-bag.common',
  'mystery-bag.fine',
  'mystery-bag.luxurious',
  'mystery-bag.beastmaster',
  'mystery-bag.artificer',
] as const;

export type MysteryBagId = (typeof MYSTERY_BAG_IDS)[number];
