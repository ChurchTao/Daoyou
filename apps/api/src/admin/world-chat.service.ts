import type {
  AdminWorldChatAction,
  AdminWorldChatMessagesResponse,
  AdminWorldChatMuteRequest,
} from '@daoyou/contracts/admin/world-chat';
import type { WorldChatListQuery } from '@daoyou/contracts/world-chat';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import { authUsers } from '@server/lib/auth/schema.js';
import type { DbClient } from '@server/lib/drizzle/db.js';
import {
  listWorldChatMutes,
  removeWorldChatMute,
  setWorldChatMutes,
} from '@server/lib/redis/worldChatModeration.js';
import { listChatMessages } from '@server/lib/repositories/chatRepository.js';
import { createMessage } from '@server/lib/repositories/worldChatRepository.js';
import { chatRequestFingerprint } from '@server/social/application/chatError.js';
import { inArray } from 'drizzle-orm';

@Injectable()
export class AdminWorldChatService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly database: DbClient) {}

  async list(
    query: WorldChatListQuery,
  ): Promise<AdminWorldChatMessagesResponse> {
    const result = await listChatMessages(
      {
        ...query,
        channel: 'world',
        includeCleared: true,
        pageSize: query.limit ?? query.pageSize,
      },
      this.database,
    );
    const users = [
      ...new Set(
        result.messages
          .map((message) => message.senderUserId)
          .filter((id) => id !== 'system'),
      ),
    ];
    return {
      success: true,
      data: result.messages,
      pagination: result.pagination,
      mutes: await listWorldChatMutes(users),
    };
  }

  async moderate(adminId: string, input: AdminWorldChatAction) {
    const text = input.action === 'clear' ? '世界频道已清屏。' : input.text;
    const data = await createMessage({
      channel: 'world',
      senderUserId: adminId,
      senderCultivatorId: null,
      senderName: '系统',
      senderRealm: '',
      senderRealmStage: '',
      messageType: input.action === 'clear' ? 'world_clear' : 'system_notice',
      textContent: text,
      payload: { text },
      clientMessageId: input.clientMessageId,
      requestFingerprint: chatRequestFingerprint(input),
    });
    return { success: true, data };
  }

  async muteStatus(userId: string) {
    return {
      success: true,
      data: (await listWorldChatMutes([userId]))[userId] ?? null,
    };
  }

  async mute(
    userId: string,
    adminId: string,
    input: AdminWorldChatMuteRequest,
  ) {
    const { data } = await this.muteAccounts([userId], adminId, input);
    return { success: true, data: data[userId] };
  }

  async muteAccounts(
    userIds: string[],
    adminId: string,
    input: AdminWorldChatMuteRequest,
  ) {
    const users = await this.database
      .select({ id: authUsers.id })
      .from(authUsers)
      .where(inArray(authUsers.id, userIds));
    if (users.length !== userIds.length)
      throw new HttpException({ success: false, error: '账号不存在' }, 404);
    const data = await setWorldChatMutes(userIds, adminId, input);
    return { success: true, data };
  }

  async unmute(userId: string) {
    await removeWorldChatMute(userId);
    return { success: true, data: null };
  }
}
