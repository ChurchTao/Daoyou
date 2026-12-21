import {
  CreateShareSchema,
  ShareSelectionSchema,
  type CreateShareInput,
  type CreateShareResponse,
  type SharePreviewResponse,
  type ShareSelection,
} from '@daoyou/contracts/sharing';
import {
  Controller,
  Header,
  HttpCode,
  Inject,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Access, CurrentCultivator } from '@server/auth/access.js';
import { apiErrorFilter } from '@server/http/error-filter.js';
import { JsonBody } from '@server/http/json-body.js';
import { ZodPipe } from '@server/http/zod.pipe.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { ZodError } from 'zod';
import { SharingService } from './sharing.service.js';

@Controller('api/shares')
@Access('active')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: minutes(1) } })
@UseFilters(
  apiErrorFilter((error) => {
    if (error instanceof ZodError)
      return Response.json(
        { success: false, error: '分享参数无效' },
        { status: 400 },
      );
  }),
)
export class SharingController {
  constructor(
    @Inject(SharingService) private readonly shares: SharingService,
  ) {}
  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async preview(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(ShareSelectionSchema))
    selection: ShareSelection,
  ): Promise<SharePreviewResponse> {
    return { success: true, data: await this.shares.preview(actor, selection) };
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async publish(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(CreateShareSchema))
    input: CreateShareInput,
  ): Promise<CreateShareResponse> {
    return { success: true, data: await this.shares.publish(actor, input) };
  }
}
