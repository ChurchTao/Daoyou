import { ACQUISITION_HEADER } from '@daoyou/contracts/acquisition';
import {
  CAP_TOKEN_HEADER,
  DEVICE_TYPE_HINT_HEADER,
} from '@daoyou/contracts/http';
import { resolveCorsOrigin } from './origins.js';

export const apiCorsOptions = {
  origin: resolveCorsOrigin,
  allowHeaders: [
    'Content-Type',
    'Authorization',
    'Idempotency-Key',
    ACQUISITION_HEADER,
    CAP_TOKEN_HEADER,
    DEVICE_TYPE_HINT_HEADER,
  ],
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true,
  maxAge: 600,
};
