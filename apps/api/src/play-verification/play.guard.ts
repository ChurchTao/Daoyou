import {
  HttpException,
  Inject,
  Injectable,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { GameRequest } from '../http/request.js';
import { PlayVerificationService } from './play.service.js';

@Injectable()
export class OnlinePlayGuard implements CanActivate {
  constructor(
    @Inject(PlayVerificationService)
    private readonly play: PlayVerificationService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const { user, sessionId } = context
      .switchToHttp()
      .getRequest<GameRequest>().gameContext;
    if (!user || !sessionId)
      throw new HttpException({ error: '请先登录' }, 401);
    await this.play.admit(user.id, sessionId);
    return true;
  }
}

// Opt in on the individual mutation handler. Authentication still runs first.
export const RequiresOnlinePlay = () => UseGuards(OnlinePlayGuard);
