import { resolveApiUrl } from '@app/lib/api/url';
import type { CapErrorEvent, CapWidget } from 'cap-widget';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import './cap-captcha.css';
import { loadCapWidget } from './capLoader';

export interface CapCaptchaHandle {
  reset: () => void;
}

const verifyLabel = '道友，点一下验证';
const verifiedLabel = '好啦，验证通过';
const retryLabel = '这次没通过，点一下再试';

interface CapCaptchaProps {
  endpoint: string;
  ref?: Ref<CapCaptchaHandle>;
  onSolve: (token: string) => void;
  onReset?: () => void;
  onError?: (error: CapErrorEvent['detail']) => void;
  helpHref?: string;
  helpLabel?: string;
}

export function CapCaptcha({
  endpoint,
  ref,
  onSolve,
  onReset,
  onError,
  helpHref = '/login',
  helpLabel = '返回登录页',
}: CapCaptchaProps) {
  const widget = useRef<CapWidget>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let mounted = true;
    void loadCapWidget().then(
      () => {
        if (mounted) setState('ready');
      },
      () => {
        if (mounted) setState('error');
      },
    );
    return () => {
      mounted = false;
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      reset: () => widget.current?.reset(),
    }),
    [],
  );

  if (state !== 'ready') {
    return (
      <p className="text-ink-secondary text-sm" role="status">
        {state === 'error'
          ? '验证没能加载出来，刷新页面再试一下。'
          : '正在准备验证…'}
      </p>
    );
  }

  return (
    <cap-widget
      ref={widget}
      className="game-cap-captcha"
      data-cap-api-endpoint={resolveApiUrl(endpoint)}
      data-cap-lang="zh-cn"
      data-cap-disable-haptics=""
      data-cap-i18n-initial-state={verifyLabel}
      data-cap-i18n-verify-aria-label={verifyLabel}
      data-cap-i18n-verifying-label="稍等一下，正在验证…"
      data-cap-i18n-verifying-aria-label="正在验证，请稍候"
      data-cap-i18n-solved-label={verifiedLabel}
      data-cap-i18n-verified-aria-label={verifiedLabel}
      data-cap-i18n-error-label={retryLabel}
      data-cap-i18n-error-aria-label={retryLabel}
      data-cap-i18n-csp-error-label="这页暂时无法验证"
      data-cap-i18n-wasm-disabled="这次验证可能慢一些，请稍候"
      data-cap-troubleshooting-url={helpHref}
      data-cap-i18n-troubleshooting-label={helpLabel}
      onsolve={(event) => onSolve(event.detail.token)}
      onreset={onReset}
      onerror={(event) => {
        if (event.detail?.isCap) {
          onReset?.();
          onError?.(event.detail);
        }
      }}
    />
  );
}
