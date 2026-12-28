import {
  SPONSORSHIP_TIER_IDS,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import { z } from 'zod';

export const SponsorshipCheckoutRequestSchema = z
  .object({
    tier: z.enum(SPONSORSHIP_TIER_IDS),
    publicListing: z.boolean().default(true),
    customAmountFen: z.number().int().min(1).max(100_000_000).optional(),
  })
  .strict();

export const SponsorshipClaimRequestSchema = z
  .object({
    code: z.string().trim().min(8).max(64),
    publicListing: z.boolean().default(true),
  })
  .strict();

export const SponsorshipVisibilityRequestSchema = z
  .object({ isPublic: z.boolean() })
  .strict();

export const SponsorshipPublicQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const SponsorshipSubscriptionTransferSchema = z
  .object({
    expectedCultivatorId: z.uuid().nullable(),
    cultivatorId: z.uuid(),
  })
  .strict();

export type SponsorshipSubscriptionSummary = {
  id: string;
  providerUserId: string | null;
  name: string;
  afdianPlanId: string;
  cultivatorId: string | null;
  cultivatorName: string | null;
  endsAt: string | null;
};

export type SponsorshipCheckoutRequest = z.infer<
  typeof SponsorshipCheckoutRequestSchema
>;
export type SponsorshipClaimRequest = z.infer<
  typeof SponsorshipClaimRequestSchema
>;

/** Reward dates are Shanghai calendar dates, even when mail is claimed later. */
export type SubscriptionCalendar = {
  today: string;
  plans: {
    id: string;
    name: string;
    tier: SponsorshipTierId | null;
    endsAt: string | null;
  }[];
  grantDates: string[];
};

export const SubscriptionGiftSchema = z.strictObject({
  giftId: z.uuid(),
  cultivatorId: z.uuid(),
  planId: z.string().min(1).max(64),
  days: z.number().int().min(1).max(3650),
  reason: z.string().trim().min(1).max(200),
  sendMail: z.boolean(),
  expectedEndsAt: z.iso.datetime(),
});

export type SubscriptionGift = z.infer<typeof SubscriptionGiftSchema>;

export type SubscriptionGiftOverview = {
  cultivatorId: string;
  name: string;
  plans: { id: string; name: string; endsAt: string | null | undefined }[];
  gifts: {
    giftId: string;
    planName: string;
    days: number;
    reason: string;
    giftedBy: string;
    effectiveAt: string;
    revokedAt: string | null;
  }[];
};
