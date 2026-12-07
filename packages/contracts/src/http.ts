export const DEVICE_TYPE_HINT_HEADER = 'x-daoyou-device-type';

export type ApiSuccess<TData, TMeta = undefined> = {
  success: true;
  data: TData;
  meta?: TMeta;
};

export type ApiFailure = {
  success: false;
  error: string;
  details?: unknown;
};

export type ApiResult<TData, TMeta = undefined> =
  ApiSuccess<TData, TMeta> | ApiFailure;

export const CAP_TOKEN_HEADER = 'x-cap-token';

export const AUTH_CAP_ACTIONS = [
  'sign-in',
  'sign-up',
  'password-reset',
  'email-otp',
] as const;
export type AuthCapAction = (typeof AUTH_CAP_ACTIONS)[number];
