import { tierColorMap } from '@app/components/design-system/badge-colors';
import { resolveItemPresentation } from '@app/components/feature/items/presentation/registry';
import type { LotteryTile } from '@app/components/feature/lottery/LotteryGrid';
import { getSpiritStoneColor } from '@app/components/ui/spiritStoneFormat';
import { REALM_ORDER } from '@daoyou/constants/realms';
import type { OpenMysteryBagResult } from '@daoyou/contracts/inventory';
import {
  BEAST_REFINEMENT,
  BEAST_SKILL_CONTENT,
  BEASTMASTER_EXCLUSIVE_SKILL_IDS,
  STANDARD_SUPERIOR_BOOK_IDS,
} from '@daoyou/game-content/beasts';
import { FORMATIONS } from '@daoyou/game-content/formations';
import { BEAST_REJUVENATION } from '@daoyou/game-content/items/beasts';
import { BLUEPRINTS } from '@daoyou/game-content/items/equipment';
import { MYSTERY_BAG_REWARD_DATA } from '@daoyou/game-content/items/mystery-bags';
import type { MysteryBagId } from '@daoyou/game-domain/inventory';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { loadMysteryBagRewards } from '@daoyou/game-rules/items/mystery-bags';
import { formatCompactGameNumber } from '@daoyou/game-rules/presentation/numbers';
import { rewardDisplayItem } from '@daoyou/game-rules/rewards/materials';

type PrizeTile = LotteryTile & {
  matches: (result: OpenMysteryBagResult) => boolean;
  material?: true;
};

const { pools } = loadMysteryBagRewards(MYSTERY_BAG_REWARD_DATA);

export function mysteryBagPrizes(bagId: MysteryBagId): PrizeTile[] {
  return pools[bagId].map((reward) => {
    switch (reward.type) {
      case 'spirit_stones': {
        const color = getSpiritStoneColor(reward.max);
        return {
          title: '灵石',
          icon: '💰',
          titleColor: color,
          quantityColor: color,
          caption: `≤${formatCompactGameNumber(reward.max)}`,
          quantity: reward.min,
          maxQuantity: reward.max,
          description: '抽中后，灵石直接计入余额。',
          matches: ({ destination, quantity }) =>
            destination === 'currency' &&
            quantity >= reward.min &&
            quantity <= reward.max,
        };
      }
      case 'material': {
        const ore = reward.materialType === 'ore';
        const type = ore ? '矿石' : '灵材';
        return {
          title: `${reward.rank}${type}`,
          icon: ore ? '🪨' : '💎',
          titleColor: tierColorMap[reward.rank],
          quantity: reward.quantity,
          description: ore
            ? '随机获得一种同品阶的矿石，可用于炼器。'
            : '随机获得一种同品阶的灵材。',
          // Each material tier in a bag grants a different quantity.
          matches: ({ destination, quantity }) =>
            destination !== 'currency' && quantity === reward.quantity,
          material: true,
        };
      }
      case 'formation_manual':
        return {
          title: '阵法秘籍',
          icon: '📖',
          titleColor: tierColorMap['仙品'],
          quantity: 1,
          description: '随机获得一本秘籍，可用于研习所载阵法。',
          matches: ({ name }) =>
            Object.values(FORMATIONS).some(
              (formation) => formation.name === name,
            ),
        };
      case 'blueprint': {
        const { minRealm: min, maxRealm: max } = reward;
        return {
          title: min === max ? `${min}图纸` : '道装图纸',
          icon: '📜',
          titleColor: min === max ? tierColorMap[min] : 'text-ink',
          quantity: reward.quantity,
          description: `用于铸造${min === max ? `${min}期` : `${min}至${max}期`}道装，具体部位随机。`,
          matches: ({ name }) =>
            BLUEPRINTS.some((item) => {
              if (item.name !== name) return false;
              const order = REALM_ORDER[getLevelRealmStage(item.level).realm];
              return order >= REALM_ORDER[min] && order <= REALM_ORDER[max];
            }),
        };
      }
      case 'superior_book':
      case 'special_book': {
        const special = reward.type === 'special_book';
        return {
          title: special ? '特殊传承灵印' : '上品传承灵印',
          icon: '📕',
          titleColor: tierColorMap['神品'],
          quantity: reward.quantity,
          description: special
            ? '随机获得一种御兽师专属传承，可供灵兽领悟。'
            : '随机获得一种上品传承，可供灵兽领悟。',
          matches: ({ name }) =>
            BEAST_SKILL_CONTENT.some(
              (skill) =>
                skill.book &&
                skill.name === name &&
                (special
                  ? BEASTMASTER_EXCLUSIVE_SKILL_IDS.has(skill.id)
                  : STANDARD_SUPERIOR_BOOK_IDS.includes(`book.${skill.id}`)),
            ),
        };
      }
      case 'item': {
        const item = rewardDisplayItem(reward.item);
        const { summary } = resolveItemPresentation(item);
        return {
          title: summary.name ?? item.name,
          icon: summary.icon,
          titleColor: summary.color,
          quantity: item.quantity,
          maxQuantity: reward.maxQuantity,
          description:
            item.definitionId === BEAST_REJUVENATION.id
              ? BEAST_REJUVENATION.description
              : BEAST_REFINEMENT.items.find(
                  ({ id }) => id === item.definitionId,
                )?.description,
          matches: ({ name }) => name === item.name,
        };
      }
    }
  });
}

export function mysteryBagLandingIndex(
  grid: readonly PrizeTile[],
  reward: OpenMysteryBagResult,
): number | null {
  // The result has no prize ID. Prefer named rewards over materials matched by quantity.
  const named: number[] = [];
  const material: number[] = [];
  grid.forEach((tile, index) => {
    if (tile.matches(reward)) (tile.material ? material : named).push(index);
  });
  const matches = named.length ? named : material;
  return matches[Math.floor(Math.random() * matches.length)] ?? null;
}
