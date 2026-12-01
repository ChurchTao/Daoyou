import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { redisLockErrorResponse } from '@server/lib/http/errors.js';
import { AttributeResetServiceError } from '@server/cultivator/application/AttributeResetService.js';
import { RedeemClaimError } from '@server/admin/application/RedeemCodeApplicationService.js';
import { PlayerCommandIdempotencyError } from '@server/player/application/state/CommandExecutors.js';
import { AttributePlanError } from './application/AttributePlans.js';
import {
  AttributeAllocateCommandSchema,
  AttributeAllocationSchema,
  AttributePlanActivateSchema,
  AttributePlanCreateSchema,
  AttributePlanPreviewSchema,
  AttributeResetCommandSchema,
  type AttributeAllocateCommand,
  type AttributeAllocationRequest,
  type AttributePlanActivateRequest,
  type AttributePlanCreateRequest,
} from '@daoyou/contracts/character/attributes';
import { z } from 'zod';
import { Access, CurrentCultivator } from '../auth/access.js';
import { apiErrorFilter } from '../http/error-filter.js';
import { FirstQuery } from '../http/first-query.js';
import { JsonBody, JsonBodyParseError } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { ProfileService } from './profile.service.js';

const TitleSchema = z.object({
  title: z.string().min(2).max(8).optional().nullable(),
});
const RedeemSchema = z.object({ code: z.string().trim().min(1).max(64) });
const AttributeErrors = apiErrorFilter((error) => {
  if (error instanceof JsonBodyParseError) return undefined;
  if (error instanceof z.ZodError)
    return Response.json(
      { error: '参数错误', details: error.flatten() },
      { status: 400 },
    );
  const lock = redisLockErrorResponse(error);
  if (lock) return lock;
  if (error instanceof AttributePlanError || error instanceof AttributeResetServiceError ||
      error instanceof PlayerCommandIdempotencyError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : '属性分配失败';
  if (
    [
      '请选择要分配的属性点',
      '角色不存在',
      '未分配属性点不足',
    ].includes(message)
  )
    return Response.json(
      { error: message },
      { status: message === '角色不存在' ? 404 : 400 },
    );
});
const RedeemErrors = apiErrorFilter((error) => {
  if (error instanceof JsonBodyParseError) return undefined;
  if (error instanceof z.ZodError)
    return Response.json(
      { error: '参数错误', details: error.flatten() },
      { status: 400 },
    );
  const lock = redisLockErrorResponse(error);
  if (lock) return lock;
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === '23505'
  )
    return Response.json({ error: '该兑换码你已使用过' }, { status: 400 });
  if (error instanceof RedeemClaimError)
    return Response.json({ error: error.message }, { status: error.status });
  console.error('Redeem claim error:', error);
  return Response.json({ error: '兑换失败，请稍后重试' }, { status: 500 });
});

@Controller('api/cultivator')
@Access('active')
export class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profile: ProfileService,
  ) {}

  @Post('active-reincarnate')
  @HttpCode(200)
  reincarnate(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.profile.reincarnate(actor);
  }


  @Get('qi/logs')
  qiLogs(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @FirstQuery('page') page?: string,
    @FirstQuery('pageSize') pageSize?: string,
  ) {
    return this.profile.qiLogs(actor.cultivatorId, page, pageSize);
  }

  @Post('title')
  @HttpCode(200)
  title(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(TitleSchema)) input: z.infer<typeof TitleSchema>,
  ) {
    return this.profile.title(actor, input.title);
  }

  @Post('attributes/preview')
  @HttpCode(200)
  preview(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(AttributeAllocationSchema))
    input: AttributeAllocationRequest,
  ) {
    return this.profile.preview(actor, input);
  }

  @Post('attributes/allocate')
  @HttpCode(200)
  @UseFilters(AttributeErrors)
  allocate(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AttributeAllocateCommandSchema))
    input: AttributeAllocateCommand,
  ) {
    return this.profile.allocate(actor, input);
  }

  @Post('attributes/reset')
  @HttpCode(200)
  @UseFilters(AttributeErrors)
  reset(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ emptyFallback: {} }, new ZodPipe(AttributeResetCommandSchema))
    input: z.infer<typeof AttributeResetCommandSchema>,
  ) {
    return this.profile.reset(actor, input.attributeBasis);
  }

  @Get('attributes/plans')
  @UseFilters(AttributeErrors)
  attributePlans(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.profile.attributePlans(actor);
  }

  @Post('attributes/plans/preview')
  @HttpCode(200)
  @UseFilters(AttributeErrors)
  previewPlan(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AttributePlanPreviewSchema)) input: z.infer<typeof AttributePlanPreviewSchema>,
  ) {
    return this.profile.previewPlan(actor, input.slot);
  }

  @Post('attributes/plans/create')
  @HttpCode(200)
  @UseFilters(AttributeErrors)
  createPlan(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AttributePlanCreateSchema)) input: AttributePlanCreateRequest,
  ) {
    return this.profile.createPlan(actor, input);
  }

  @Post('attributes/plans/activate')
  @HttpCode(200)
  @UseFilters(AttributeErrors)
  activatePlan(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AttributePlanActivateSchema)) input: AttributePlanActivateRequest,
  ) {
    return this.profile.activatePlan(actor, input);
  }

  @Post('redeem-code/claim')
  @HttpCode(200)
  @UseFilters(RedeemErrors)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 8, ttl: minutes(10) } })
  redeem(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(RedeemSchema)) input: z.infer<typeof RedeemSchema>,
  ) {
    return this.profile.redeem(actor, input.code);
  }
}
