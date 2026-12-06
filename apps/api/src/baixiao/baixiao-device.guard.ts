import { isBaixiaoPlayableDeviceType } from '@daoyou/contracts/baixiao/device';
import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { getRequestDeviceType } from '@server/http/request-device.js';
import type { Request } from 'express';

export function canPlayBaixiaoOnDevice(request: Request) {
  return isBaixiaoPlayableDeviceType(getRequestDeviceType(request));
}

@Injectable()
export class BaixiaoDeviceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!canPlayBaixiaoOnDevice(request))
      throw new ForbiddenException('请使用手机或平板参加百晓盛会。');
    return true;
  }
}
