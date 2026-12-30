import {
  AuthChoiceCard,
  AuthPageShell,
  toErrorMessage,
  useAuthFeedback,
} from '@app/components/auth';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { AndroidDownloadLink } from '@app/components/feature/AndroidDownloadLink';
import { usePwaInstall } from '@app/components/providers/PwaInstallProvider';
import { platformCapabilities } from '@app/lib/platform';

import { useAuth, type AuthActionError } from '@app/lib/auth/authContext';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

export default function LoginRoute() {
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get('token');

  if (resetToken) {
    return (
      <Navigate
        to={`/reset-password?token=${encodeURIComponent(resetToken)}`}
        replace
      />
    );
  }

  return <LoginChoicePage />;
}

function InstallEntry() {
  const pwa = usePwaInstall();
  if (!platformCapabilities.pwa) return null;
  if (!pwa.ios) return <AndroidDownloadLink />;
  if (pwa.standalone || pwa.status === 'unavailable') return null;
  return (
    <Button variant="primary" onClick={() => void pwa.install()}>
      添加到主屏幕
    </Button>
  );
}

function LoginChoicePage() {
  const { signInWithGitHub } = useAuth();
  const { dialogOutlet, showErrorDialog } = useAuthFeedback();
  const [loading, setLoading] = useState(false);

  const handleGitHubSignIn = async () => {
    setLoading(true);

    try {
      const { error } = await signInWithGitHub('/game');

      if (error) {
        throw error;
      }
    } catch (error) {
      setLoading(false);
      showErrorDialog(
        toErrorMessage(error as AuthActionError, 'GitHub 登录失败'),
        '登录失败',
      );
    }
  };

  return (
    <>
      <AuthPageShell
        title="【登录】"
        lead="选择一种登录方式。"
        footer={
          <>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-ink-secondary">还没有账号？</span>
              <ButtonLink href="/signup" variant="primary">
                去注册
              </ButtonLink>
              <span className="text-ink-secondary/50 px-1" aria-hidden="true">
                ·
              </span>
              <span className="text-ink-secondary">忘记密码？</span>
              <ButtonLink href="/forgot-password" variant="secondary">
                找回密码
              </ButtonLink>
            </div>
            <InstallEntry />
          </>
        }
      >
        <div className="space-y-3">
          <AuthChoiceCard
            href="/login/email"
            title="邮箱验证码"
            description="通过邮箱验证码登录。首次使用该邮箱时会自动注册。"
            accent="primary"
          />
          <AuthChoiceCard
            href="/login/password"
            title="密码登录"
            description="使用邮箱和密码登录。"
          />
          {platformCapabilities.githubAuth && (
            <AuthChoiceCard
              onClick={handleGitHubSignIn}
              disabled={loading}
              title={loading ? 'GitHub 登录中……' : 'GitHub 登录'}
              description="已有 GitHub 账号时可直接登录。"
            />
          )}
        </div>
      </AuthPageShell>
      {dialogOutlet}
    </>
  );
}
