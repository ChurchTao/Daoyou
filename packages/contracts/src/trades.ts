import type { BeastTradePreview } from '@daoyou/game-domain/beasts';
import { z } from 'zod';
import type { CultivatorPortraitRef } from './cultivatorAvatar.js';
import type { InventoryView } from './inventory.js';

export const TRADE_ITEM_SLOTS = 3;
export const TRADE_BEAST_SLOTS = 1;
export const TRADE_STACK_LIMIT = 99;
export const DAILY_TRADE_LIMIT = 5;

const asset = z.strictObject({ id: z.uuid(), revision: z.int().nonnegative() });
const unique = (rows: { id: string }[]) =>
  new Set(rows.map((row) => row.id)).size === rows.length;
export const TradeOfferSchema = z.strictObject({
  stones: z.int().min(0).max(1_000_000_000),
  items: z
    .array(
      asset.extend({ quantity: z.int().positive().max(TRADE_STACK_LIMIT) }),
    )
    .max(TRADE_ITEM_SLOTS)
    .refine(unique),
  beasts: z.array(asset).max(TRADE_BEAST_SLOTS),
});
export const TradeInviteSchema = z.strictObject({
  targetId: z.uuid(),
  useTradeTalisman: z.boolean().optional(),
  requestId: z.uuid(),
});
export const TradeInvitesReadSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(200),
});
export const TradeActionSchema = z.strictObject({
  requestId: z.uuid(),
  offerRevision: z.int().nonnegative(),
  action: z.enum(['accept', 'reject', 'cancel', 'lock', 'unlock', 'confirm']),
});
export const TradeEditSchema = TradeActionSchema.omit({ action: true }).extend({
  offer: TradeOfferSchema,
});
export type TradeAction = z.infer<typeof TradeActionSchema>;
export type TradeEdit = z.infer<typeof TradeEditSchema>;
export type TradeOffer = z.infer<typeof TradeOfferSchema>;
export type TradeSide = {
  id: string;
  name: string;
  offer: TradeOffer;
  items: Pick<
    InventoryView['items'][number],
    'id' | 'name' | 'definitionId' | 'quantity' | 'instanceData'
  >[];
  beasts: (BeastTradePreview & { id: string })[];
  locked: boolean;
  confirmed: boolean;
};
export type TradeStatus =
  'invited' | 'open' | 'completed' | 'cancelled' | 'rejected' | 'expired';
export type TradeView = {
  id: string;
  status: TradeStatus;
  revision: number;
  offerRevision: number;
  expiresAt: string;
  notice: string | null;
  sender: TradeSide;
  recipient: TradeSide;
};
export type TradeDetails = TradeView & { dailyRemaining: number };
export type IncomingTradeInvite = {
  id: string;
  senderId: string;
  senderName: string;
  senderPortrait?: CultivatorPortraitRef;
  senderRealm?: string;
  senderRealmStage?: string;
  expiresAt: string;
  offerRevision: number;
  unread: boolean;
};
export type CurrentTrades = {
  trade: TradeView | null;
  incoming: IncomingTradeInvite[];
};
