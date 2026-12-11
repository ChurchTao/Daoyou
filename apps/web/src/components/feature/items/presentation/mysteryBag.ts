import { tierColorMap } from '@app/components/design-system/badge-colors';
import { findMysteryBag } from '@daoyou/game-content/items/mystery-bags';
import type { MysteryBagId } from '@daoyou/game-domain/inventory';
import { describeMysteryBagRewards } from '@daoyou/game-rules/items/mystery-bags';
import { field, quantity } from './helpers';
import type { ItemAdapter } from './types';

const mysteryBagIcons = {
  'mystery-bag.beastmaster': 'icon:item-mystery-bag-beastmaster',
  'mystery-bag.artificer': 'icon:item-mystery-bag-artificer',
  'mystery-bag.common': 'icon:item-mystery-bag-common',
  'mystery-bag.fine': 'icon:item-mystery-bag-fine',
  'mystery-bag.luxurious': 'icon:item-mystery-bag-luxurious',
} satisfies Record<MysteryBagId, string>;

const chanceColors = {
  常见: 'text-ink-secondary',
  时见: 'text-teal',
  少见: 'text-tier-di',
  罕见: 'text-tier-xian',
  极罕见: 'text-amber-800 dark:text-wood',
} as const;

export const mysteryBagAdapter: ItemAdapter = (item, definition) => {
  const bag = findMysteryBag(definition.id)!;
  return {
    summary: {
      icon: mysteryBagIcons[bag.id],
      color: tierColorMap[bag.color],
      name: bag.name,
      subtype: bag.bagType,
      tier: bag.bagType,
      type: bag.name,
    },
    preview: (options) => {
      const rewards = describeMysteryBagRewards(bag.id);
      const header = [field('类型', bag.bagType), quantity(item, options)];
      if (rewards.kind === 'stones') {
        header.push(field('灵石档位范围', rewards.amount));
        return { header, sections: [], description: bag.description };
      }
      return {
        header,
        sections: [
          {
            title: '开袋奖池',
            entries: rewards.entries.map(({ label, chance }) => ({
              kind: 'line',
              label,
              value: chance,
              valueColor: chanceColors[chance],
              layout: 'spread',
            })),
          },
        ],
        description: bag.description,
      };
    },
  };
};
