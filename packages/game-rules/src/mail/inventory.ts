import { z } from 'zod';
import { ItemGrantSchema } from '../inventory/index.js';

export const MailInventoryGrantSchema = ItemGrantSchema.safeExtend({
  quantity: z.number().int().positive().max(2147483647),
});


export function mailLocationText(locations: string[] = []) {
  return locations
    .map(
      (v) =>
        ({
          bag: '随身物品',
          storage: '储藏室',
          vault: '洞府宝库',
          beasts: '灵兽仓',
        })[v] ?? v,
    )
    .join('、');
}
