import type { AuthCapAction } from '@daoyou/contracts/http';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { CapRequestContext } from '@server/lib/captcha/cap-request.js';
import { authCapContext } from '@server/lib/captcha/cap-scenes.js';
import {
  createCapChallenge,
  isCapEnabled,
  redeemCapChallenge,
  storeAuthCapToken,
  type CapSolution,
} from '@server/lib/captcha/cap.js';

@Injectable()
export class CaptchaService {
  config() {
    return { enabled: isCapEnabled() };
  }

  challenge(action: AuthCapAction, request: CapRequestContext) {
    return createCapChallenge(authCapContext(action), request);
  }

  async redeem(
    action: AuthCapAction,
    request: CapRequestContext,
    solution: CapSolution,
  ) {
    try {
      const result = await redeemCapChallenge(
        authCapContext(action),
        request,
        solution,
      );
      if (!result.success) return { success: false, reason: result.reason };
      await storeAuthCapToken(action, result.token, result.expires);
      return { success: true, token: result.token, expires: result.expires };
    } catch {
      throw new ServiceUnavailableException(
        '人机验证服务暂不可用，请稍后重试。',
      );
    }
  }
}
