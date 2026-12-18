import { GrowthQuerySchema, type GrowthQuery } from '@daoyou/contracts/admin/growth';
import { GrowthService } from './growth.service.js';
import type {
  AdminAiUsageQuery,
  AdminAiUsageResponse,
} from '@daoyou/contracts/admin/ai-usage';
import type {
  AdminCaptchaEventDetail,
  AdminCaptchaEventsPage,
  AdminCaptchaOverview,
  AdminCaptchaSensitiveDetail,
} from '@daoyou/contracts/admin/captcha';
import type { ApiSuccess } from '@daoyou/contracts/http';
import {
  AdminOnlineCharactersQuerySchema,
  AdminOnlineTrendQuerySchema,
  type AdminOnlineCharactersQuery,
  type AdminOnlineTrendRange,
} from '@daoyou/contracts/admin/online-users';
import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  UseFilters,
} from '@nestjs/common';
import { isAdminUserId } from '@server/lib/auth/adminAccess.js';
import type { AuthUser } from '@server/lib/auth/types.js';
import {
  AdminCaptchaEventsQuerySchema,
  readCapEvent,
  readCapEvents,
  readCapOverview,
  readCapSensitiveDetail,
} from '@server/lib/captcha/cap-stats.js';
import { isCapEnabled } from '@server/lib/captcha/cap.js';
import { AiUsageService } from '@server/llm/ai-usage.service.js';
import { Access, CurrentUser } from '../auth/access.js';
import { FirstQuery } from '../http/first-query.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { AdminErrors } from './admin-errors.js';
import { AdminAiUsageQuerySchema } from './ai-usage-input.js';
import { AdminFeedbackService } from './feedback.service.js';
import { MonitoringService } from './monitoring.service.js';
import { SettingsService } from './settings.service.js';

@Controller('api/admin')
@Access('admin')
@UseFilters(AdminErrors)
export class AdminController {
  constructor(
    @Inject(GrowthService) private readonly growth: GrowthService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(MonitoringService) private readonly monitoring: MonitoringService,
    @Inject(AdminFeedbackService)
    private readonly feedback: AdminFeedbackService,
    @Inject(AiUsageService) private readonly aiUsage: AiUsageService,
  ) {}

  @Get('session')
  session(@CurrentUser() user: AuthUser) {
    return { success: true, userId: user.id, email: user.email };
  }

  @Get('captcha')
  @Header('Cache-Control', 'private, no-store')
  async captcha(): Promise<ApiSuccess<AdminCaptchaOverview>> {
    return { success: true, data: await readCapOverview(isCapEnabled()) };
  }

  @Get('captcha/events')
  @Header('Cache-Control', 'private, no-store')
  async captchaEvents(
    @FirstQuery(new ZodPipe(AdminCaptchaEventsQuerySchema))
    query: Parameters<typeof readCapEvents>[0],
  ): Promise<ApiSuccess<AdminCaptchaEventsPage>> {
    return { success: true, data: await readCapEvents(query) };
  }

  @Get('captcha/events/:id')
  @Header('Cache-Control', 'private, no-store')
  async captchaEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ApiSuccess<AdminCaptchaEventDetail>> {
    return { success: true, data: await readCapEvent(id, isAdminUserId(user.id)) };
  }

  @Get('captcha/events/:id/sensitive')
  @Access('account-admin')
  @Header('Cache-Control', 'private, no-store')
  async captchaSensitiveDetail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ApiSuccess<AdminCaptchaSensitiveDetail>> {
    return { success: true, data: await readCapSensitiveDetail(id, user.id) };
  }

  @Get('announcement')
  announcement() {
    return this.settings.announcement();
  }

  @Patch('announcement')
  updateAnnouncement(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) input: unknown,
  ) {
    return this.settings.updateAnnouncement(user.id, input);
  }

  @Get('community-group')
  community() {
    return this.settings.community();
  }

  @Patch('community-group')
  updateCommunity(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) input: unknown,
  ) {
    return this.settings.updateCommunity(user.id, input);
  }

  @Get('ai-usage')
  async readAiUsage(
    @FirstQuery(new ZodPipe(AdminAiUsageQuerySchema)) query: AdminAiUsageQuery,
  ): Promise<AdminAiUsageResponse> {
    return { success: true, data: await this.aiUsage.snapshot(query) };
  }

  // Pricing edits are persisted settings; the running AiModule keeps its startup snapshot.
  @Get('ai-pricing')
  aiPricing() {
    return this.settings.aiPricing();
  }

  @Patch('ai-pricing')
  updateAiPricing(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) input: unknown,
  ) {
    return this.settings.updateAiPricing(user.id, input);
  }

  @Get('growth')
  @Header('Cache-Control', 'private, no-store')
  async readGrowth(@FirstQuery(new ZodPipe(GrowthQuerySchema)) query: GrowthQuery) {
    return { success: true, data: await this.growth.read(query) };
  }

  @Get('online-users')
  @Header('Cache-Control', 'private, no-store')
  onlineUsers() {
    return this.monitoring.onlineUsers();
  }

  @Get('online-users/trend')
  @Header('Cache-Control', 'private, no-store')
  onlineTrend(
    @FirstQuery(new ZodPipe(AdminOnlineTrendQuerySchema)) query: { range: AdminOnlineTrendRange },
  ) {
    return this.monitoring.onlineTrend(query.range);
  }

  @Get('online-users/characters')
  @Header('Cache-Control', 'private, no-store')
  onlineCharacters(
    @FirstQuery(new ZodPipe(AdminOnlineCharactersQuerySchema)) query: AdminOnlineCharactersQuery,
  ) {
    return this.monitoring.onlineCharacters(query);
  }

  @Get('feedback')
  listFeedback(@FirstQuery() query: Record<string, string | undefined>) {
    return this.feedback.list(query);
  }

  @Patch('feedback/:id/status')
  updateFeedback(
    @Param('id') id: string,
    @JsonBody({ fallback: null }) input: unknown,
  ) {
    return this.feedback.update(id, input);
  }
}
