import type { AuthCapAction } from '@daoyou/contracts/http';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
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

  challenge(action: AuthCapAction) {
    return createCapChallenge(authCapContext(action));
  }

  async redeem(action: AuthCapAction, solution: CapSolution) {
    try {
      const result = await redeemCapChallenge(authCapContext(action), solution);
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
