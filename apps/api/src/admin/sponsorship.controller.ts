import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseFilters,
} from '@nestjs/common';
import type { AuthUser } from '@server/lib/auth/types.js';
import { Access, CurrentUser } from '../auth/access.js';
import { FirstQuery } from '../http/first-query.js';
import { JsonBody } from '../http/json-body.js';
import { AdminErrors } from './admin-errors.js';
import { AdminSponsorshipService } from './sponsorship.service.js';

@Controller('api/admin/sponsorship')
@Access('admin')
@UseFilters(AdminErrors)
export class AdminSponsorshipController {
  constructor(
    @Inject(AdminSponsorshipService)
    private readonly service: AdminSponsorshipService,
  ) {}
  @Get('config')
  config() {
    return this.service.config();
  }
  @Put('config')
  updateConfig(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.service.updateConfig(user.id, body);
  }
  @Post('ping')
  @HttpCode(200)
  ping() {
    return this.service.ping();
  }
  @Get('orders')
  orders(@FirstQuery() query: Record<string, string | undefined>) {
    return this.service.orders(query);
  }
  @Get('orders/:id')
  detail(@Param('id') id: string) {
    return this.service.detail(id);
  }
  @Post('orders/:id/retry')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.retry(user.id, id);
  }
  @Post('orders/:id/revoke')
  @HttpCode(200)
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.revoke(user.id, id);
  }
  @Post('orders/:id/rotate-claim')
  @HttpCode(200)
  rotateClaim(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.rotateClaim(user.id, id);
  }
  @Post('snapshots/:id/reveal')
  @HttpCode(200)
  reveal(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.reveal(user.id, id);
  }
  @Get('subscription-check')
  inspectSubscriptions() {
    return this.service.inspectSubscriptions();
  }
  @Get('subscriptions')
  subscriptions(@FirstQuery('providerUserId') providerUserId?: string) {
    return this.service.subscriptions(providerUserId);
  }
  @Post('subscriptions/:id/transfer')
  @HttpCode(200)
  transferSubscription(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.service.transferSubscription(user.id, id, body);
  }
  @Get('subscription-gifts/:cultivatorId')
  gifts(@Param('cultivatorId') id: string) {
    return this.service.gifts(id);
  }
  @Post('subscription-gifts')
  gift(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.service.gift(user.id, body);
  }
  @Post('subscription-gifts/:giftId/revoke')
  @HttpCode(200)
  revokeGift(
    @CurrentUser() user: AuthUser,
    @Param('giftId') id: string,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.service.revokeGift(user.id, id, body);
  }
  @Post('manual-grants')
  @HttpCode(201)
  grant(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.service.grant(user.id, body);
  }
}
