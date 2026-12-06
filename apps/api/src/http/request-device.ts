import { DEVICE_TYPE_HINT_HEADER } from '@daoyou/contracts/http';
import type { Request } from 'express';
import { UAParser } from 'ua-parser-js';

export function getRequestDeviceType(request: Request) {
  const device = new UAParser(request.get('user-agent') ?? '').getDevice();
  if (device.type) return device.type;
  // Desktop-mode iPadOS can send the same UA as a Mac.
  if (
    device.model === 'Macintosh' &&
    request.get(DEVICE_TYPE_HINT_HEADER) === 'tablet'
  )
    return 'tablet';
  return undefined;
}
