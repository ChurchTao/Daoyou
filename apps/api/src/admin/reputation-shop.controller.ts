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
import {
  shopDetail,
  shopOverview,
  shopPage,
  weeklySales,
} from './application/ShopAnalyticsReader.js';
import { AdminReputationShopService } from './reputation-shop.service.js';

@Controller('api/admin/reputation-shop')
@Access('admin')
@UseFilters(AdminErrors)
export class AdminReputationShopController {
  constructor(
    @Inject(AdminReputationShopService)
    private readonly shop: AdminReputationShopService,
  ) {}

  @Get()
  async list(@FirstQuery() query: Record<string, string | undefined>) {
    const result = await this.shop.list(query.status);
    return { ...result, weekly: await weeklySales('reputation') };
  }

  @Get('analytics')
  async analytics(@FirstQuery() query: Record<string, string | undefined>) {
    return { overview: await shopOverview('reputation', query) };
  }
  @Get('analytics/items')
  sales(@FirstQuery() query: Record<string, string | undefined>) {
    return shopPage('reputation', query);
  }
  @Get('analytics/items/:id')
  detail(
    @Param('id') id: string,
    @FirstQuery() query: Record<string, string | undefined>,
  ) {
    return shopDetail('reputation', id, query);
  }

  @Post()
  @HttpCode(200)
  create(
    @CurrentUser() user: AuthUser,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.shop.create(user.id, body);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @JsonBody({ fallback: null }) body: unknown,
  ) {
    return this.shop.update(user.id, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.shop.archive(user.id, id);
  }
}
