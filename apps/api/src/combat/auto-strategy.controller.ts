import {
  AutoResetSchema,
  AutoSaveSchema,
  AutoShareRequestSchema,
} from '@daoyou/contracts/combat/auto';
import {
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Post,
  Put,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AutoStrategyError } from '@server/combat/application/CombatV6AutoStrategyService.js';
import { CombatV6BuildError } from '@server/combat/application/CombatV6BuildService.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { z } from 'zod';
import { Access, CurrentCultivator } from '../auth/access.js';
import { apiErrorFilter } from '../http/error-filter.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { AutoStrategyService } from './auto-strategy.service.js';

const StrategyErrors = apiErrorFilter((error) => {
  if (error instanceof AutoStrategyError || error instanceof CombatV6BuildError)
    return Response.json(
      { success: false, error: error.message },
      { status: 409 },
    );
  if (error instanceof z.ZodError)
    return Response.json(
      { success: false, error: '策略格式无效' },
      { status: 400 },
    );
  console.error('[combat-auto-strategy]', error);
  return Response.json(
    { success: false, error: '策略操作失败，请稍后重试' },
    { status: 500 },
  );
});

@Controller('api/combat-v6/auto-strategy')
@Access('active')
@UseFilters(StrategyErrors)
export class AutoStrategyController {
  constructor(
    @Inject(AutoStrategyService)
    private readonly strategies: AutoStrategyService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  read(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.strategies.read(actor.cultivatorId);
  }

  @Get('decision')
  @Header('Cache-Control', 'no-store')
  decision(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.strategies.decision(actor.cultivatorId);
  }

  @Post('share')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: minutes(1) } })
  @Header('Cache-Control', 'no-store')
  share(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(AutoShareRequestSchema))
    input: z.infer<typeof AutoShareRequestSchema>,
  ) {
    return this.strategies.share(actor.cultivatorId, input);
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  save(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(AutoSaveSchema))
    input: z.infer<typeof AutoSaveSchema>,
  ) {
    return this.strategies.update(actor.cultivatorId, input);
  }

  @Delete()
  @Header('Cache-Control', 'no-store')
  reset(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(AutoResetSchema))
    input: z.infer<typeof AutoResetSchema>,
  ) {
    return this.strategies.update(actor.cultivatorId, input);
  }
}
