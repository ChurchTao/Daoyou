import {
  TradeActionSchema,
  TradeEditSchema,
  TradeInviteSchema,
  TradeInvitesReadSchema,
  type TradeAction,
  type TradeEdit,
} from '@daoyou/contracts/trades';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseFilters,
} from '@nestjs/common';
import { Access, CurrentCultivator } from '@server/auth/access.js';
import { apiErrorFilter } from '@server/http/error-filter.js';
import { JsonBody } from '@server/http/json-body.js';
import { ZodPipe } from '@server/http/zod.pipe.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { redisLockErrorResponse } from '@server/lib/http/errors.js';
import { z } from 'zod';
import { TradesService } from './trades.service.js';

@Controller('api/trades')
@Access('active')
@UseFilters(
  apiErrorFilter((e) =>
    e instanceof z.ZodError
      ? Response.json(
          { error: '交易参数无效', details: e.issues },
          { status: 400 },
        )
      : (redisLockErrorResponse(e) ?? undefined),
  ),
)
export class TradesController {
  constructor(@Inject(TradesService) private readonly trades: TradesService) {}
  @Get('current')
  @Header('Cache-Control', 'private, no-store')
  current(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.trades.current(actor);
  }
  @Post('invitations/read')
  @HttpCode(204)
  markInvitesRead(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(
      { fallback: undefined, limit: 16384 },
      new ZodPipe(TradeInvitesReadSchema),
    )
    body: z.infer<typeof TradeInvitesReadSchema>,
  ) {
    return this.trades.markInvitesRead(actor, body.ids);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  read(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @Param('id', new ZodPipe(z.uuid())) id: string,
  ) {
    return this.trades.read(actor, id);
  }
  @Post()
  @HttpCode(200)
  invite(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(
      { fallback: undefined, limit: 16384 },
      new ZodPipe(TradeInviteSchema),
    )
    body: z.infer<typeof TradeInviteSchema>,
  ) {
    return this.trades.invite(
      actor,
      body.targetId,
      body.requestId,
      body.useTradeTalisman,
    );
  }
  @Post(':id/actions')
  @HttpCode(200)
  act(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @Param('id', new ZodPipe(z.uuid())) id: string,
    @JsonBody(
      { fallback: undefined, limit: 16384 },
      new ZodPipe(TradeActionSchema),
    )
    body: TradeAction,
  ) {
    return this.trades.mutate(actor, id, body);
  }
  @Put(':id/offer')
  edit(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @Param('id', new ZodPipe(z.uuid())) id: string,
    @JsonBody(
      { fallback: undefined, limit: 16384 },
      new ZodPipe(TradeEditSchema),
    )
    body: TradeEdit,
  ) {
    return this.trades.mutate(actor, id, body);
  }
}
