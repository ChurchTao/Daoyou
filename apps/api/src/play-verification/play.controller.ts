import {
  Controller,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard, minutes } from '@nestjs/throttler';
import { readCapRequest } from '@server/lib/captcha/cap-request.js';
import {
  CAP_REDEEM_BODY_LIMIT,
  CapSolutionSchema,
  type CapSolution,
} from '@server/lib/captcha/cap.js';
import type { Request } from 'express';
import { z } from 'zod';
import { Access, CurrentCultivator, CurrentSessionId } from '../auth/access.js';
import { apiErrorFilter } from '../http/error-filter.js';
import { JsonBody, JsonBodyParseError } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import type { ActiveCultivatorRef } from '../lib/auth/types.js';
import { PlayVerificationService } from './play.service.js';

const Answer = z.object({
  id: z.uuid(),
  answer: z.array(z.int().min(0).max(63)).min(1).max(16),
});
@Controller('api/play-verification')
@Access('active')
@UseFilters(
  apiErrorFilter((error) =>
    error instanceof z.ZodError || error instanceof JsonBodyParseError
      ? Response.json(
          { success: false, error: '验证参数无效。' },
          { status: 400 },
        )
      : undefined,
  ),
)
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 12, ttl: minutes(1) } })
export class PlayVerificationController {
  constructor(
    @Inject(PlayVerificationService)
    private readonly play: PlayVerificationService,
  ) {}

  @Post('challenge')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  challenge(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @CurrentSessionId() sessionId: string,
  ) {
    return this.play.challenge(actor.userId, sessionId);
  }

  @Post('cap/:id/challenge')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  capChallenge(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @CurrentSessionId() sessionId: string,
    @Param('id', new ZodPipe(z.uuid())) id: string,
    @Req() request: Request,
  ) {
    return this.play.capChallenge(
      actor.userId,
      sessionId,
      id,
      readCapRequest(request),
    );
  }

  @Post('cap/:id/redeem')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  capRedeem(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @CurrentSessionId() sessionId: string,
    @Param('id', new ZodPipe(z.uuid())) id: string,
    @Req() request: Request,
    @JsonBody(
      { limit: CAP_REDEEM_BODY_LIMIT, fallback: undefined },
      new ZodPipe(CapSolutionSchema),
    )
    solution: CapSolution,
  ) {
    return this.play.capRedeem(
      actor.userId,
      sessionId,
      id,
      readCapRequest(request),
      solution,
    );
  }

  @Post('answer')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  answer(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @CurrentSessionId() sessionId: string,
    @JsonBody(new ZodPipe(Answer)) input: z.infer<typeof Answer>,
  ) {
    return this.play.answer(actor, sessionId, input.id, input.answer);
  }
}
