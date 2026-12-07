import {
  CapCaptcha,
  type CapCaptchaHandle,
} from '@app/components/ui/captcha/CapCaptcha';
import { apiFetch } from '@app/lib/api/fetch';
import type { AuthCapAction } from '@daoyou/contracts/http';
import { useEffect, useState, type RefObject } from 'react';

interface AuthCaptchaFieldProps {
  action: AuthCapAction;
  error?: string;
  captchaRef: RefObject<CapCaptchaHandle | null>;
  onPayloadChange: (payload: string | null) => void;
}

export function AuthCaptchaField({
  action,
  error,
  captchaRef,
  onPayloadChange,
}: AuthCaptchaFieldProps) {
  const [config, setConfig] = useState<
    'loading' | 'enabled' | 'disabled' | 'error'
  >('loading');

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch('/api/captcha/config', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Captcha config unavailable');
        const { enabled } = await response.json();
        if (typeof enabled !== 'boolean')
          throw new Error('Invalid captcha config');
        if (controller.signal.aborted) return;
        setConfig(enabled ? 'enabled' : 'disabled');
        onPayloadChange(enabled ? null : '');
      })
      .catch(() => {
        if (!controller.signal.aborted) setConfig('error');
      });
    return () => controller.abort();
  }, [onPayloadChange]);

  if (config === 'disabled') return null;

  return (
    <div className="space-y-2">
      {config === 'enabled' ? (
        <CapCaptcha
          ref={captchaRef}
          endpoint={`/api/captcha/${action}/`}
          onSolve={onPayloadChange}
          onReset={() => onPayloadChange(null)}
        />
      ) : (
        <p className="text-ink-secondary text-sm" role="status">
          {config === 'error'
            ? '验证没能加载出来，刷新页面再试一下。'
            : '正在准备验证…'}
        </p>
      )}
      {error && (
        <p className="text-crimson text-[0.8rem]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
