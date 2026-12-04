import { z } from 'zod';
import type { CultivatorPortraitRef } from './cultivatorAvatar.js';
import type { ChatShowcase } from './world-chat-messages.js';
import {
  WorldChatBeastShowcaseMessageSchema,
  WorldChatItemShowcaseMessageSchema,
} from './world-chat.js';

export const DIRECT_MESSAGE_COOLDOWN_MS = 1000;

export const OpenDirectConversationSchema = z
  .object({ cultivatorId: z.string().uuid() })
  .strict();
const DirectTextMessageSchema = z
  .object({
    clientMessageId: z.string().uuid(),
    text: z
      .string()
      .trim()
      .refine((value) => {
        const length = Array.from(value).length;
        return length >= 1 && length <= 500;
      }, '消息长度需在 1–500 字之间'),
  })
  .strict();
const showcaseMeta = {
  clientMessageId: z.uuid(),
  textContent: z
    .string()
    .trim()
    .refine((text) => Array.from(text).length <= 100, '附言限 100 字')
    .optional(),
};
export type DirectPartyInvite = {
  partyId: string;
  expiresAt: number;
  accepted: boolean;
};
export type DirectMessageExt =
  ChatShowcase | { messageType: 'party_invite'; payload: DirectPartyInvite };

export const SendDirectMessageSchema = z.union([
  z.strictObject({
    messageType: z.literal('party_invite'),
    clientMessageId: z.uuid(),
    partyId: z.uuid(),
  }),
  DirectTextMessageSchema,
  WorldChatItemShowcaseMessageSchema.omit({ replyToMessageId: true }).extend(
    showcaseMeta,
  ),
  WorldChatBeastShowcaseMessageSchema.omit({ replyToMessageId: true }).extend(
    showcaseMeta,
  ),
]);
export type SendDirectMessageRequest = z.infer<typeof SendDirectMessageSchema>;
export const ReadDirectMessagesSchema = z
  .object({ messageId: z.string().uuid() })
  .strict();
export const DirectMessagesQuerySchema = z
  .object({
    beforeCursor: z
      .string()
      .regex(/^\d+$/)
      .refine((value) => Number.isSafeInteger(Number(value)))
      .optional(),
    afterCursor: z
      .string()
      .regex(/^\d+$/)
      .refine((value) => Number.isSafeInteger(Number(value)))
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine(
    (value) => !(value.beforeCursor && value.afterCursor),
    '不能同时指定前后游标',
  );
export type DirectMessagesQuery = z.infer<typeof DirectMessagesQuerySchema>;
export const DirectConversationsQuerySchema = z.object({
  beforeCursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type DirectConversationsQuery = z.infer<
  typeof DirectConversationsQuerySchema
>;
export interface DirectConversationsPage {
  conversations: DirectConversationDTO[];
  pagination: { nextCursor: string | null; hasMore: boolean };
}

export interface DirectConversationDTO {
  id: string;
  peer: {
    cultivatorId: string | null;
    name: string;
    portrait?: CultivatorPortraitRef;
  };
  myCultivatorId: string | null;
  myPortrait?: CultivatorPortraitRef;
  archived: boolean;
  canSend: boolean;
  unavailableReason: string | null;
  lastSequence: number;
  lastReadSequence: number;
  unreadCount: number;
  lastMessage: {
    text: string | null;
    mine: boolean;
    createdAt: string;
    expired: boolean;
  } | null;
  updatedAt: string;
}
export interface DirectMessageDTO {
  id: string;
  conversationId: string;
  sequence: number;
  clientMessageId: string;
  showcase?: ChatShowcase | null;
  partyInvite?: DirectPartyInvite | null;
  senderName: string;
  senderCultivatorId: string | null;
  mine: boolean;
  text: string | null;
  expired: boolean;
  createdAt: string;
}
export interface DirectMessagesPage {
  conversation: DirectConversationDTO;
  messages: DirectMessageDTO[];
  pagination: {
    beforeCursor: string | null;
    afterCursor: string;
    hasMoreBefore: boolean;
    hasMoreAfter: boolean;
  };
}
