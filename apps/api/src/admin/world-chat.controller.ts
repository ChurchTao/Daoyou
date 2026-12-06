import {
  AdminWorldChatActionSchema,
  AdminWorldChatBatchMuteSchema,
  AdminWorldChatMuteRequestSchema,
  type AdminWorldChatAction,
  type AdminWorldChatBatchMuteRequest,
  type AdminWorldChatMuteRequest,
} from '@daoyou/contracts/admin/world-chat';
import {
  WorldChatListQuerySchema,
  type WorldChatListQuery,
} from '@daoyou/contracts/world-chat';
import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  UseFilters,
} from '@nestjs/common';
import type { AuthUser } from '@server/lib/auth/types.js';
import { z } from 'zod';
import { Access, CurrentUser } from '../auth/access.js';
import { FirstQuery } from '../http/first-query.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { AdminErrors } from './admin-errors.js';
import { AdminWorldChatService } from './world-chat.service.js';

@Controller('api/admin/world-chat')
@Access('admin')
@UseFilters(AdminErrors)
export class AdminWorldChatController {
  constructor(
    @Inject(AdminWorldChatService) private readonly chat: AdminWorldChatService,
  ) {}

  @Get('messages')
  @Header('Cache-Control', 'private, no-store')
  list(
    @FirstQuery(new ZodPipe(WorldChatListQuerySchema))
    query: WorldChatListQuery,
  ) {
    return this.chat.list(query);
  }

  @Post('moderation')
  @HttpCode(200)
  moderate(
    @CurrentUser() actor: AuthUser,
    @JsonBody({ fallback: undefined }, new ZodPipe(AdminWorldChatActionSchema))
    input: AdminWorldChatAction,
  ) {
    return this.chat.moderate(actor.id, input);
  }

  @Get('mutes/:userId')
  @Header('Cache-Control', 'private, no-store')
  status(@Param('userId', new ZodPipe(z.uuid().toLowerCase())) userId: string) {
    return this.chat.muteStatus(userId);
  }

  @Post('mutes')
  @HttpCode(200)
  batchMute(
    @CurrentUser() actor: AuthUser,
    @JsonBody(
      { fallback: undefined },
      new ZodPipe(AdminWorldChatBatchMuteSchema),
    )
    input: AdminWorldChatBatchMuteRequest,
  ) {
    return this.chat.muteAccounts(input.userIds, actor.id, input);
  }

  @Post('mutes/:userId')
  @HttpCode(200)
  mute(
    @Param('userId', new ZodPipe(z.uuid().toLowerCase())) userId: string,
    @CurrentUser() actor: AuthUser,
    @JsonBody(
      { fallback: undefined },
      new ZodPipe(AdminWorldChatMuteRequestSchema),
    )
    input: AdminWorldChatMuteRequest,
  ) {
    return this.chat.mute(userId, actor.id, input);
  }

  @Delete('mutes/:userId')
  unmute(@Param('userId', new ZodPipe(z.uuid().toLowerCase())) userId: string) {
    return this.chat.unmute(userId);
  }
}
