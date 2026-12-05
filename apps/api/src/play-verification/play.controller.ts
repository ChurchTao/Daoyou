import {
  Controller,
  Header,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard, minutes } from '@nestjs/throttler';
import { z } from 'zod';
import { Access, CurrentCultivator, CurrentSessionId } from '../auth/access.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import type { ActiveCultivatorRef } from '../lib/auth/types.js';
import { PlayVerificationService } from './play.service.js';

const Answer = z.object({
  id: z.uuid(),
  answer: z.array(z.int().min(0).max(63)).min(1).max(16),
});
@Controller('api/play-verification')
@Access('active')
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
