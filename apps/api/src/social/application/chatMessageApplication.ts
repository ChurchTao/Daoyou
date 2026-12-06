import type {
  WorldChatCreateMessageRequest,
  WorldChatMessageChannel,
  WorldChatMessageDTO,
  WorldChatMessageType,
  WorldChatPayload,
} from '@daoyou/contracts/world-chat';
import { readCultivatorPublicIdentity } from '@server/cultivator/facts.js';
import { type DbClient } from '@server/lib/drizzle/db.js';
import { findChatMessageRequest } from '@server/lib/repositories/chatRepository.js';
import {
  createCombatV6ReplayShare,
  findOwnedCombatV6Replay,
} from '@server/lib/repositories/combatV6ReplayRepository.js';
import { chatTextFilter } from '@server/social/application/textFilter.js';
import { ChatError, chatRequestFingerprint } from './chatError.js';
import { buildChatShowcase } from './chatShowcase.js';

export class ChatMessageApplicationError extends ChatError {}

function countChars(input: string): number {
  return Array.from(input).length;
}

function normalizeText(
  payload: Extract<WorldChatCreateMessageRequest, { messageType: 'text' }>,
): string {
  return (payload.textContent ?? payload.payload?.text ?? '').trim();
}

export async function createCultivatorChatMessage(params: {
  request: Exclude<
    WorldChatCreateMessageRequest,
    { messageType: 'red_packet' }
  >;
  userId: string;
  cultivatorId: string;
  channel: Extract<WorldChatMessageChannel, 'world' | 'sect'>;
  sectId: string | null;
  database: DbClient;
  acquireCooldown(
    cultivatorId: string,
    realm: string,
  ): Promise<{ allowed: boolean; remainingSeconds: number }>;
  persist(input: {
    senderUserId: string;
    senderCultivatorId: string;
    senderName: string;
    senderRealm: string;
    senderRealmStage: string;
    channel: Extract<WorldChatMessageChannel, 'world' | 'sect'>;
    sectId: string | null;
    messageType: WorldChatMessageType;
    textContent?: string;
    payload: WorldChatPayload;
    clientMessageId?: string;
    requestFingerprint?: string;
    replyToMessageId?: string;
  }): Promise<WorldChatMessageDTO>;
}): Promise<WorldChatMessageDTO> {
  const fingerprint = chatRequestFingerprint({
    channel: params.channel,
    sectId: params.sectId,
    request: params.request,
  });
  const existing = await findChatMessageRequest(
    params.userId,
    params.request.clientMessageId,
    fingerprint,
    params.database,
  );
  if (existing) return existing;
  const identity = await readCultivatorPublicIdentity(
    params.cultivatorId,
    params.database,
  );
  const persist: typeof params.persist = async (input) => {
    const cooldown = await params.acquireCooldown(
      params.cultivatorId,
      identity.realm,
    );
    if (!cooldown.allowed)
      throw new ChatMessageApplicationError(
        `请 ${cooldown.remainingSeconds} 秒后再发言`,
        429,
        cooldown.remainingSeconds,
      );
    return params.persist(input);
  };

  const senderBase = {
    senderUserId: params.userId,
    senderCultivatorId: params.cultivatorId,
    senderName: identity.name,
    senderRealm: identity.realm,
    senderRealmStage: identity.realmStage,
    channel: params.channel,
    sectId: params.sectId,
    clientMessageId: params.request.clientMessageId,
    requestFingerprint: fingerprint,
    replyToMessageId: params.request.replyToMessageId,
  };

  const filter = chatTextFilter(params.channel);
  if (params.request.messageType === 'text') {
    const text = normalizeText(params.request);
    const textLength = countChars(text);
    if (textLength < 1 || textLength > 100) {
      throw new ChatMessageApplicationError('消息长度需在 1-100 字之间', 400);
    }
    const filteredText = filter.mask(text).text;
    return persist({
      ...senderBase,
      messageType: 'text',
      textContent: filteredText,
      payload: { text: filteredText },
    });
  }

  if (params.request.messageType === 'combat_v6_replay') {
    if (params.channel !== 'world')
      throw new ChatMessageApplicationError('战绩只能分享到世界聊天', 400);
    const archive = await findOwnedCombatV6Replay(
      params.request.battleId,
      params.cultivatorId,
      params.database,
    );
    const participant = archive?.replay?.participants.find(
      (entry) =>
        entry.cultivatorId === params.cultivatorId &&
        entry.userId === params.userId,
    );
    if (!archive || !participant)
      throw new ChatMessageApplicationError('战斗回放不存在', 404);
    const shareCode = await createCombatV6ReplayShare(
      params.request.battleId,
      params.cultivatorId,
      params.userId,
      params.database,
    );
    if (!shareCode)
      throw new ChatMessageApplicationError('战斗回放不存在', 404);
    const text = filter.mask(params.request.textContent?.trim() ?? '').text;
    const payload = {
      version: 1 as const,
      shareCode,
      sides: archive.sides,
      roundCount: archive.roundCount,
      text: text || undefined,
    };
    return persist({
      ...senderBase,
      messageType: 'combat_v6_replay',
      textContent: payload.text,
      payload,
    });
  }

  const showcase = await buildChatShowcase(
    params.cultivatorId,
    params.request,
    params.database,
    filter,
  );
  return persist({
    ...senderBase,
    ...showcase,
    textContent: showcase.payload.text,
  });
}
