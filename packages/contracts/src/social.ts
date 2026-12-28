import { z } from 'zod';

export const BLACKLIST_REASON_LIMIT = 200;
export const SocialBlacklistSchema = z.strictObject({
  reason: z.string().max(BLACKLIST_REASON_LIMIT).trim().optional(),
});
export type SocialBlacklistInput = z.infer<typeof SocialBlacklistSchema>;

export interface SocialBlacklistEntryDTO {
  id: string;
  name: string;
  reason: string | null;
  createdAt: string;
}

export interface SocialBlockDTO {
  id: string;
  name: string;
  createdAt: string;
}
export interface SocialSummary {
  unreadMessages: number;
  archivedUnreadMessages: number;
  friendRequests: number;
  mentorshipRequests: number;
  mentorshipReadyToGraduate: number;
}
