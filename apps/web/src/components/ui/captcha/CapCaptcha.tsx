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
          ? '无法加载验证组件，请刷新后重试。'
          : '正在加载验证…'}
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
      data-cap-i18n-initial-state="完成人机验证"
      data-cap-i18n-verify-aria-label="完成人机验证"
      data-cap-i18n-error-label="验证未通过，点击重试"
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
