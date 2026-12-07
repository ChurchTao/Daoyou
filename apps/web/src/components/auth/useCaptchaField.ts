import type { CapCaptchaHandle } from '@app/components/ui/captcha/CapCaptcha';
import { useCallback, useRef, useState } from 'react';

export function useCaptchaField() {
  const captchaRef = useRef<CapCaptchaHandle | null>(null);
  const [captchaPayload, setCaptchaPayload] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState('');

  const updateCaptchaPayload = useCallback((payload: string | null) => {
    setCaptchaPayload(payload);
    if (payload !== null) {
      setCaptchaError('');
    }
  }, []);

  const ensureCaptcha = () => {
    if (captchaPayload === null) {
      setCaptchaError('请先完成人机验证');
      return null;
    }

    setCaptchaError('');
    return captchaPayload;
  };

  const resetCaptcha = () => {
    captchaRef.current?.reset();
    setCaptchaPayload((payload) => (payload === '' ? '' : null));
    setCaptchaError('');
  };

  return {
    captchaRef,
    captchaError,
    ensureCaptcha,
    resetCaptcha,
    setCaptchaError,
    setCaptchaPayload: updateCaptchaPayload,
  };
}
