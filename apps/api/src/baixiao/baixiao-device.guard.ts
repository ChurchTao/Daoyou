import { isBaixiaoMobileDevice } from '@daoyou/contracts/baixiao/meet';
import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

@Injectable()
export class BaixiaoDeviceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!isBaixiaoMobileDevice(request.headers['user-agent']))
      throw new ForbiddenException('请使用手机或平板参加百晓盛会。');
    return true;
  }
}
