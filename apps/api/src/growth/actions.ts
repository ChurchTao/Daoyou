import type { DbTransaction } from '@server/lib/drizzle/db.js';
import { collectGrowth } from './collection.js';

// Only server-selected command sources. Never infer activity from recipients, topic names or HTTP success.
const actions = new Set([
  'story_passage_complete',
  'story_performance_complete',
  'story_guide_complete',
  'retreat_cultivate',
  'retreat_breakthrough',
  'combat-v6-manuals',
  'combat-v6-sect',
  'manual_enlightenment',
  'inventory-equipment',
  'inscription',
  'beasts.recover',
  'sect_join',
  'sect_task_action',
  'sect_promotion',
  'sect_construction_donate',
  'sect_transfer',
  'sect_shop_purchase',
  'sect-v6-terminal',
  'tower-v6-condition',
  'alchemy_formula',
  'alchemy_improvised',
  'alchemy_formula_analysis',
  'auction_buy',
  'auction_list',
  'auction_list_beast',
  'auction_buy_order_create',
  'auction_buy_order_supply',
  'market_purchase_v6',
  'reputation_shop_buy',
  'wild_search',
  'dungeon-v6-terminal',
  'breakthrough-terminal',
]);

// These commands can persist a turn or a garden change without any resource invalidation.
const optionalChanges = new Set([
  'dungeon_start',
  'dungeon_exorcism_start',
  'dungeon_exorcism_supply',
  'dungeon_mystery_act',
  'dungeon_mystery_deduce',
  'dungeon_mystery_talk',
  'dungeon_mystery_guard',
  'dungeon_battle_execute',
  'spirit_field_sow',
  'spirit_field_cultivate',
  'spirit_field_branch',
  'spirit_field_evolve',
  'spirit_field_harvest',
  'spirit_field_uproot',
]);

export async function collectCommand(
  tx: DbTransaction,
  userId: string,
  source: string,
  changed: boolean,
) {
  if (changed && source === 'cultivator_created') {
    await collectGrowth(tx, { userId }, { milestone: 'character_created' });
  } else if (optionalChanges.has(source) || (changed && actions.has(source))) {
    await collectGrowth(
      tx,
      { userId },
      {
        activity: source,
        milestone: source === 'sect_join' ? 'first_sect_joined' : undefined,
      },
    );
  }
}
