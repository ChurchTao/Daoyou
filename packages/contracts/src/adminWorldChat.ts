import { z } from 'zod';
import type {
  WorldChatMessageDTO,
  WorldChatPagination,
} from './world-chat-messages.js';

export const AdminWorldChatActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('clear'), clientMessageId: z.uuid() }),
  z.strictObject({
    action: z.literal('announce'),
    clientMessageId: z.uuid(),
    text: z.string().trim().min(1).max(500),
  }),
]);

export type AdminWorldChatAction = z.infer<typeof AdminWorldChatActionSchema>;

export const AdminWorldChatMuteRequestSchema = z.strictObject({
  durationMinutes: z.number().int().min(1).max(1_440),
  reason: z.string().trim().min(1, '请填写禁言原因').max(200),
});

export const MAX_WORLD_CHAT_MUTE_ACCOUNTS = 50;

export const AdminWorldChatBatchMuteSchema =
  AdminWorldChatMuteRequestSchema.extend({
    userIds: z
      .array(z.uuid().toLowerCase())
      .min(1)
      .max(MAX_WORLD_CHAT_MUTE_ACCOUNTS)
      .transform((ids) => [...new Set(ids)]),
  });

export type AdminWorldChatBatchMuteRequest = z.infer<
  typeof AdminWorldChatBatchMuteSchema
>;

export type AdminWorldChatMuteRequest = z.infer<
  typeof AdminWorldChatMuteRequestSchema
>;

export interface AdminWorldChatMute {
  userId: string;
  reason: string;
  expiresAt: string;
  createdAt: string;
  createdBy: string;
}

export interface AdminWorldChatMessagesResponse {
  success: true;
  data: WorldChatMessageDTO[];
  pagination: WorldChatPagination;
  mutes: Record<string, AdminWorldChatMute>;
}
