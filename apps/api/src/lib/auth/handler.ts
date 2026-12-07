import { CAP_TOKEN_HEADER } from '@daoyou/contracts/http';
import { auth } from '@server/lib/auth/auth.js';
import { AUTH_CAP_ACTION_BY_PATH } from '@server/lib/captcha/cap-scenes.js';
import { consumeAuthCapToken, isCapEnabled } from '@server/lib/captcha/cap.js';

const ADMIN_AUTH_PATH = '/api/auth/admin';

function authError(message: string, status = 400) {
  return Response.json(
    {
      success: false,
      error: message,
    },
    { status },
  );
}

async function validateCaptcha(request: Request): Promise<Response | null> {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, '');
  const action = AUTH_CAP_ACTION_BY_PATH.get(pathname);
  if (!action || !isCapEnabled()) return null;

  const token = request.headers.get(CAP_TOKEN_HEADER);
  if (!token) return authError('请先完成人机验证');
  try {
    if (!(await consumeAuthCapToken(action, token)))
      return authError('人机验证失败，请重试');
  } catch {
    return authError('人机验证服务暂不可用，请稍后重试', 503);
  }

  return null;
}

export async function handleAuthRequest(request: Request): Promise<Response> {
  if (
    new URL(request.url).pathname === ADMIN_AUTH_PATH ||
    new URL(request.url).pathname.startsWith(`${ADMIN_AUTH_PATH}/`)
  ) {
    return authError('未找到该接口', 404);
  }

  if (request.method === 'POST') {
    const captchaError = await validateCaptcha(request);
    if (captchaError) {
      return captchaError;
    }
  }

  return auth.handler(request);
}
