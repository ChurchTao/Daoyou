import { apiFetch } from '@app/lib/api/fetch';
import type {
  AdminCaptchaOutcome,
  AdminCaptchaRejectionReason,
  AdminCaptchaStage,
} from '@daoyou/contracts/admin/captcha';
import type { ApiResult } from '@daoyou/contracts/http';

export const CAPTCHA_ENDPOINT = '/api/admin/captcha';
export const captchaFilterKeys = [
  'from',
  'to',
  'scene',
  'stage',
  'outcome',
  'reason',
] as const;
export const captchaNumbers = new Intl.NumberFormat('zh-CN');
export const captchaTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
export const stageLabels: Record<AdminCaptchaStage, string> = {
  challenge: '签发',
  redeem: '验签',
};
export const outcomeLabels: Record<AdminCaptchaOutcome, string> = {
  issued: '已签发',
  passed: '通过',
  rejected: '拒绝',
  unavailable: '服务异常',
};
export const rejectionLabels: Record<AdminCaptchaRejectionReason, string> = {
  automated_browser: '自动化浏览器',
  agent: '自动操作代理',
  interaction: '交互信号未通过',
  browser_check: '浏览器检查未通过',
  expired: '挑战或检查结果已过期',
  already_redeemed: '挑战已使用',
  invalid: '挑战或答复无效',
  other: '其他验签错误',
};

export async function loadCaptchaData<T>(path: string, signal?: AbortSignal) {
  try {
    const response = await apiFetch(path, { cache: 'no-store', signal });
    const payload = (await response.json()) as ApiResult<T>;
    return response.ok && payload.success ? payload.data : null;
  } catch {
    return null;
  }
}

export function captchaDuration(ms: number | null) {
  return ms === null ? '—' : `${captchaNumbers.format(ms)} ms`;
}
