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
      setCaptchaError('道友，先点一下验证再继续。');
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
