import type { AuthCapAction } from '@daoyou/contracts/http';
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  AuthCapActionSchema,
  CAP_REDEEM_BODY_LIMIT,
  CapSolutionSchema,
  type CapSolution,
} from '@server/lib/captcha/cap.js';
import { JsonBody } from '../http/json-body.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { Access } from './access.js';
import { CaptchaService } from './captcha.service.js';

@Controller('api/captcha')
@Access('public')
export class CaptchaController {
  constructor(
    @Inject(CaptchaService) private readonly captcha: CaptchaService,
  ) {}

  @Get('config')
  @Header('Cache-Control', 'no-store')
  config() {
    return this.captcha.config();
  }

  @Post(':action/challenge')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  challenge(
    @Param('action', new ZodPipe(AuthCapActionSchema)) action: AuthCapAction,
  ) {
    return this.captcha.challenge(action);
  }

  @Post(':action/redeem')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  redeem(
    @Param('action', new ZodPipe(AuthCapActionSchema)) action: AuthCapAction,
    @JsonBody(
      { limit: CAP_REDEEM_BODY_LIMIT, fallback: undefined },
      new ZodPipe(CapSolutionSchema),
    )
    solution: CapSolution,
  ) {
    return this.captcha.redeem(action, solution);
  }
}
