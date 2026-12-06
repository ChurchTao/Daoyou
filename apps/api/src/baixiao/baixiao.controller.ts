import {
  BaixiaoResolveCommandSchema,
  BaixiaoTurnCommandSchema,
  BaixiaoWeekCommandSchema,
  type BaixiaoResolveCommand,
  type BaixiaoStatus,
} from '@daoyou/contracts/baixiao/meet';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { Access, CurrentCultivator } from '@server/auth/access.js';
import { apiErrorFilter } from '@server/http/error-filter.js';
import { FirstQuery } from '@server/http/first-query.js';
import { JsonBody } from '@server/http/json-body.js';
import { ZodPipe } from '@server/http/zod.pipe.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { Request } from 'express';
import { ZodError } from 'zod';
import { BaixiaoMeetService } from './application/BaixiaoMeetService.js';
import { BaixiaoStandings } from './application/BaixiaoStandings.js';
import {
  BaixiaoDeviceGuard,
  canPlayBaixiaoOnDevice,
} from './baixiao-device.guard.js';

async function timedStatus(load: () => Promise<BaixiaoStatus>) {
  const startedAt = performance.now();
  const status = await load();
  return {
    ...status,
    serverTime: Date.now(),
    serverWorkMs: performance.now() - startedAt,
  };
}

@Controller('api/baixiao-meet')
@Access('active')
@UseFilters(
  apiErrorFilter((error) =>
    error instanceof ZodError
      ? Response.json(
          { success: false, error: '作答参数无效。' },
          { status: 400 },
        )
      : undefined,
  ),
)
export class BaixiaoController {
  constructor(
    @Inject(BaixiaoMeetService) private readonly meet: BaixiaoMeetService,
    @Inject(BaixiaoStandings) private readonly standings: BaixiaoStandings,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @Req() request: Request,
  ) {
    return timedStatus(() =>
      this.meet.status(actor, canPlayBaixiaoOnDevice(request)),
    );
  }

  @Get('ranking')
  @Header('Cache-Control', 'no-store')
  ranking(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @FirstQuery('period') period: string | undefined,
  ) {
    return this.standings.ranking(actor, period === 'previous');
  }

  @Post('start')
  @UseGuards(BaixiaoDeviceGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  start(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(BaixiaoWeekCommandSchema))
    command: { week: string },
  ) {
    return timedStatus(() => this.meet.start(command.week, actor));
  }

  @Post('next')
  @UseGuards(BaixiaoDeviceGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  next(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(BaixiaoTurnCommandSchema))
    command: { week: string; position: number },
  ) {
    return timedStatus(() =>
      this.meet.next(command.week, command.position, actor),
    );
  }

  @Post('resolve')
  @UseGuards(BaixiaoDeviceGuard)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  resolve(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(BaixiaoResolveCommandSchema))
    command: BaixiaoResolveCommand,
  ) {
    return timedStatus(() => this.meet.resolve(command, actor));
  }
}
