import {
  AssistantPurchaseSchema,
  AssistantSaveSchema,
  type AssistantPurchase,
  type AssistantSave,
} from '@daoyou/contracts/assistants';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  UseFilters,
} from '@nestjs/common';
import { Access, CurrentCultivator } from '@server/auth/access.js';
import { apiErrorFilter } from '@server/http/error-filter.js';
import { JsonBody } from '@server/http/json-body.js';
import { ZodPipe } from '@server/http/zod.pipe.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import { PlayerCommandIdempotencyError } from '@server/player/application/state/CommandExecutors.js';
import { ZodError } from 'zod';
import { AssistantsService } from './assistants.service.js';

const AssistantErrors = apiErrorFilter((error) => {
  if (error instanceof PlayerCommandIdempotencyError)
    return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError)
    return Response.json({ error: '道友参数无效' }, { status: 400 });
});
@Controller('api/assistants')
@Access('active')
@UseFilters(AssistantErrors)
export class AssistantsController {
  constructor(
    @Inject(AssistantsService) private readonly service: AssistantsService,
  ) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentCultivator() actor: ActiveCultivatorRef) {
    return this.service.list(actor);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @Param('id') id: string,
  ) {
    return this.service.detail(actor, id);
  }
  @Post('purchase')
  @HttpCode(200)
  purchase(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AssistantPurchaseSchema)) input: AssistantPurchase,
  ) {
    return this.service.purchase(actor, input);
  }
  @Post('preset')
  @HttpCode(200)
  save(
    @CurrentCultivator() actor: ActiveCultivatorRef,
    @JsonBody(new ZodPipe(AssistantSaveSchema)) input: AssistantSave,
  ) {
    return this.service.save(actor, input);
  }
}
