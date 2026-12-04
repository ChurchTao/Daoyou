import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  UseFilters,
} from '@nestjs/common';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { redisLockErrorResponse } from '@server/lib/http/errors.js';
import { BeastError } from '@server/combat/application/BeastMutationGuard.js';
import { PlayerMailCommandError } from '@server/mail/application/PlayerMailApplicationService.js';
import { JournalRequestSchema } from '@daoyou/contracts/player/journal';
import { z } from 'zod';
import { Access, CurrentCultivator } from '../auth/access.js';
import { apiErrorFilter } from '../http/error-filter.js';
import { FirstQuery } from '../http/first-query.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { MailService } from './mail.service.js';

const MailIdSchema = z.object({ mailId: z.string() });
const ClaimAllErrors = apiErrorFilter((error) => {
  if (error instanceof BeastError)
    return Response.json({ error: error.message }, { status: 409 });
  return redisLockErrorResponse(error) ?? undefined;
});
const ClaimErrors = apiErrorFilter((error) => {
  if (error instanceof BeastError)
    return Response.json({ error: error.message }, { status: 409 });
  const lock = redisLockErrorResponse(error);
  if (lock) return lock;
  if (error instanceof PlayerMailCommandError)
    return Response.json({ error: error.message }, { status: error.status });
});
const ReadErrors = apiErrorFilter((error) => {
  if (error instanceof PlayerMailCommandError)
    return Response.json({ error: error.message }, { status: error.status });
});

@Controller('api/cultivator/mail')
@Access('active')
export class MailController {
  constructor(@Inject(MailService) private readonly mail: MailService) {}

  @Get()
  list(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @FirstQuery('page') page?: string,
    @FirstQuery('pageSize') pageSize?: string,
  ) {
    return this.mail.list(actor.cultivatorId, page, pageSize);
  }

  @Get('unread-count')
  unreadCount(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.mail.unreadCount(actor.cultivatorId);
  }

  @Post('claim')
  @HttpCode(200)
  @UseFilters(ClaimErrors)
  claim(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(MailIdSchema)) input: z.infer<typeof MailIdSchema>,
  ) {
    return this.mail.claim(actor, input.mailId);
  }

  @Post('claim-all')
  @HttpCode(200)
  @UseFilters(ClaimAllErrors)
  claimAll(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody({ fallback: undefined }, new ZodPipe(JournalRequestSchema))
    input: z.infer<typeof JournalRequestSchema>,
  ) {
    return this.mail.claimAll(actor, input.requestId);
  }

  @Post('read')
  @HttpCode(200)
  @UseFilters(ReadErrors)
  read(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(MailIdSchema)) input: z.infer<typeof MailIdSchema>,
  ) {
    return this.mail.read(actor, input.mailId);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.mail.readAll(actor);
  }
}
