import { platformCapabilities } from '@app/lib/platform';
import {
  buildEmailOtpTarget,
  toErrorMessage,
  validatePasswordConfirmation,
} from '@app/components/auth';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { Switch } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { InputField } from '@app/components/design-system/input';
import { Toast } from '@app/components/design-system/toast';

import { apiFetch } from '@app/lib/api/fetch';
import {
  ACCOUNT_DELETION_CONFIRMATION,
  clearAccountDeletionBrowserData,
  isAccountDeletionConfirmation,
} from '@app/lib/auth/accountDeletion';
import type { AuthActionError } from '@app/lib/auth/authState';
import { toAuthActionError } from '@app/lib/auth/authState';
import { authClient } from '@app/lib/auth/client';
import type { AccountSetPasswordResponse } from '@daoyou/contracts/account';
import type { ApiFailure } from '@daoyou/contracts/http';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  SettingsField,
  SettingsMessage,
  SettingsSection,
  settingsLabelClass,
} from './SettingsFields';
import { formatDateTime } from './utils';

type LinkedAccount = {
  providerId: string;
  accountId: string;
};

type PasswordMode = 'set' | 'change';

function getPasswordMode(accounts: LinkedAccount[]): PasswordMode {
  return accounts.some((account) => account.providerId === 'credential')
    ? 'change'
    : 'set';
}

export function AccountSettingsTab() {
  const sessionState = authClient.useSession();
  const navigate = useNavigate();
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const { add: addToast } = Toast.useToastManager();
  const user = sessionState.data?.user ?? null;
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [githubBinding, setGithubBinding] = useState(false);
  const [githubMessage, setGithubMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [logoutSubmitting, setLogoutSubmitting] = useState(false);
  const [logoutMessage, setLogoutMessage] = useState<string | null>(null);
  const [deletionExpanded, setDeletionExpanded] = useState(false);
  const [deletionConfirmation, setDeletionConfirmation] = useState('');
  const [deletionSubmitting, setDeletionSubmitting] = useState(false);
  const [deletionMessage, setDeletionMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadAccounts() {
      setAccountsLoading(true);
      setAccountsError(null);

      const { data, error } = await authClient.listAccounts();
      if (cancelled) return;

      if (error) {
        setAccountsError(
          toErrorMessage(toAuthActionError(error), '账号绑定状态读取失败'),
        );
        setAccounts([]);
      } else {
        setAccounts(
          (data ?? []).map((account) => ({
            providerId: account.providerId,
            accountId: account.accountId,
          })),
        );
      }

      setAccountsLoading(false);
    }

    void loadAccounts();

    return () => {
      cancelled = true;
    };
  }, []);

  const passwordMode = useMemo(() => getPasswordMode(accounts), [accounts]);
  const hasGithub = accounts.some((account) => account.providerId === 'github');
  const passwordConfirmationError =
    newPassword || confirmPassword
      ? validatePasswordConfirmation(newPassword, confirmPassword)
      : undefined;
  const currentPasswordError =
    passwordMode === 'change' && !currentPassword.trim()
      ? '请输入当前密码'
      : undefined;
  const canSubmitPassword =
    !accountsLoading &&
    !accountsError &&
    !passwordSubmitting &&
    !!newPassword.trim() &&
    !passwordConfirmationError &&
    !currentPasswordError;

  const resetPasswordForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handlePasswordSubmit = async () => {
    if (!canSubmitPassword) return;

    setPasswordSubmitting(true);
    setPasswordMessage(null);

    try {
      if (passwordMode === 'change') {
        const { error } = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions,
        });

        if (error) {
          throw toAuthActionError(error);
        }
      } else {
        const response = await apiFetch('/api/account/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword }),
        });
        const result = (await response.json()) as
          AccountSetPasswordResponse | ApiFailure;

        if (!response.ok || !result.success) {
          throw {
            message:
              'success' in result && !result.success
                ? result.error
                : '设置密码失败',
            status: response.status,
          } satisfies AuthActionError;
        }

        setAccounts((current) => [
          ...current,
          { providerId: 'credential', accountId: 'credential' },
        ]);
      }

      resetPasswordForm();
      setPasswordMessage({
        type: 'success',
        text: passwordMode === 'change' ? '密码已更新。' : '密码已设置。',
      });
    } catch (error) {
      setPasswordMessage({
        type: 'error',
        text: toErrorMessage(error as AuthActionError, '密码维护失败'),
      });
    } finally {
      setPasswordSubmitting(false);
    }
  };

  const handleBindGithub = async () => {
    if (hasGithub || githubBinding) return;

    setGithubBinding(true);
    setGithubMessage(null);

    const { error } = await authClient.linkSocial({
      provider: 'github',
      callbackURL: '/game/settings?tab=account',
      errorCallbackURL: '/game/settings?tab=account',
    });

    if (error) {
      setGithubMessage({
        type: 'error',
        text: toErrorMessage(toAuthActionError(error), 'GitHub 绑定失败'),
      });
      setGithubBinding(false);
    }
  };

  const handleSignOut = async () => {
    if (logoutSubmitting) return;

    let didNavigate = false;
    setLogoutSubmitting(true);
    setLogoutMessage(null);

    try {
      const { error } = await authClient.signOut();
      if (error) {
        throw toAuthActionError(error);
      }

      addToast({ title: '已退出登录', type: 'success' });
      didNavigate = true;
      navigate('/login', { replace: true });
    } catch (error) {
      const message = toErrorMessage(error as AuthActionError, '退出登录失败');
      setLogoutMessage(message);
      throw new Error(message, { cause: error });
    } finally {
      if (!didNavigate) {
        setLogoutSubmitting(false);
      }
    }
  };

  const openLogoutConfirm = () => {
    if (logoutSubmitting) return;

    infoDialog.openWithPayload(
      <AlertDialog.Surface
        title={'退出登录'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={handleSignOut}
              onComplete={() => infoDialog.close()}
              loadingLabel={'退出中……'}
            >
              {'确认退出'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {'确定要退出当前账号吗？退出后需要重新登录才能继续游历。'}
      </AlertDialog.Surface>,
    );
  };

  const handleDeleteAccount = async () => {
    if (
      deletionSubmitting ||
      !isAccountDeletionConfirmation(deletionConfirmation)
    ) {
      return;
    }

    let didNavigate = false;
    setDeletionSubmitting(true);
    setDeletionMessage(null);

    try {
      const { error } = await authClient.deleteUser();
      if (error) {
        throw toAuthActionError(error);
      }

      clearAccountDeletionBrowserData();
      addToast({ title: '账号已注销', type: 'success' });
      didNavigate = true;
      navigate('/login', { replace: true });
    } catch (error) {
      const message = toErrorMessage(
        error as AuthActionError,
        '账号注销失败，请稍后重试',
      );
      setDeletionMessage(message);
      addToast({ title: message, type: 'danger' });
    } finally {
      if (!didNavigate) {
        setDeletionSubmitting(false);
      }
    }
  };

  const cancelDeleteAccount = () => {
    if (deletionSubmitting) return;
    setDeletionExpanded(false);
    setDeletionConfirmation('');
    setDeletionMessage(null);
  };

  return (
    <>
      <div className="space-y-6">
        <SettingsSection>
          <SettingsField label="用户 ID" value={user?.id ?? '—'} mono />
          <SettingsField label="昵称" value={user?.name || '—'} />
          <SettingsField label="邮箱" value={user?.email || '—'} mono />
          <SettingsField
            label="邮箱验证"
            value={user?.emailVerified ? '已验证' : '未验证'}
          />
          <SettingsField
            label="账号创建时间"
            value={formatDateTime(user?.createdAt)}
          />
        </SettingsSection>

        <SettingsSection
          title="密码维护"
          description={
            passwordMode === 'change'
              ? '使用当前密码更新登录密码。'
              : '当前账号尚未设置密码，可在此添加邮箱密码登录方式。'
          }
        >
          <div className="grid gap-4">
            {passwordMode === 'change' ? (
              <InputField
                label="当前密码"
                type="password"
                value={currentPassword}
                onValueChange={setCurrentPassword}
                error={currentPassword ? undefined : currentPasswordError}
                disabled={passwordSubmitting}
                size="sm"
                labelClassName={settingsLabelClass}
              />
            ) : null}
            <InputField
              label={passwordMode === 'change' ? '新密码' : '登录密码'}
              type="password"
              value={newPassword}
              onValueChange={setNewPassword}
              disabled={passwordSubmitting}
              size="sm"
              labelClassName={settingsLabelClass}
            />
            <InputField
              label="确认密码"
              type="password"
              value={confirmPassword}
              onValueChange={setConfirmPassword}
              error={passwordConfirmationError}
              disabled={passwordSubmitting}
              size="sm"
              labelClassName={settingsLabelClass}
            />

            {passwordMode === 'change' ? (
              <label
                className={`flex items-center justify-between gap-3 ${passwordSubmitting ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                <span className="text-ink min-w-0 text-sm leading-6">
                  更新后退出其他设备
                </span>
                <Switch
                  checked={revokeOtherSessions}
                  onCheckedChange={setRevokeOtherSessions}
                  disabled={passwordSubmitting}
                  aria-label="更新后退出其他设备"
                />
              </label>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                onClick={handlePasswordSubmit}
                disabled={!canSubmitPassword}
                loading={passwordSubmitting}
                loadingLabel="处理中……"
              >
                {passwordMode === 'change' ? '修改密码' : '设置密码'}
              </Button>
              {passwordMode === 'change' ? (
                <ButtonLink
                  href={buildEmailOtpTarget('/forgot-password', {
                    email: user?.email,
                  })}
                  variant="secondary"
                >
                  忘记当前密码？邮件重置
                </ButtonLink>
              ) : null}
              {passwordMessage ? (
                <SettingsMessage type={passwordMessage.type}>
                  {passwordMessage.text}
                </SettingsMessage>
              ) : null}
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          title="GitHub 绑定"
          description={
            accountsLoading
              ? '正在读取绑定状态……'
              : hasGithub
                ? '当前账号已绑定 GitHub。'
                : !platformCapabilities.githubAuth
                  ? '请在网页版绑定 GitHub 账号。'
                  : '绑定后可使用 GitHub 登录当前账号。'
          }
        >
          {platformCapabilities.githubAuth && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant={hasGithub ? 'secondary' : 'primary'}
                onClick={handleBindGithub}
                disabled={accountsLoading || hasGithub}
                loading={githubBinding}
                loadingLabel="跳转中……"
              >
                {hasGithub ? '已绑定' : '绑定 GitHub'}
              </Button>
            </div>
          )}

          {accountsError ? (
            <ContentState kind="error">{accountsError}</ContentState>
          ) : null}
          {githubMessage ? (
            <SettingsMessage type={githubMessage.type} className="mt-3 block">
              {githubMessage.text}
            </SettingsMessage>
          ) : null}
        </SettingsSection>

        <SettingsSection
          title="跨服转移"
          description="定向导出角色或查看目标服的导入审核。导出后原角色会暂时冻结。"
        >
          <ButtonLink href="/transfer">管理转服</ButtonLink>
        </SettingsSection>

        <SettingsSection
          title="登录状态"
          description="退出当前浏览器的登录状态，不会删除账号或角色数据。"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              onClick={openLogoutConfirm}
              disabled={deletionSubmitting}
              loading={logoutSubmitting}
              loadingLabel="退出中……"
            >
              退出登录
            </Button>
            {logoutMessage ? (
              <SettingsMessage type="error">{logoutMessage}</SettingsMessage>
            ) : null}
          </div>
        </SettingsSection>

        <SettingsSection
          title="注销账号"
          description="此操作无法撤销，请确认已了解注销后的影响。"
          className="border-crimson/35 bg-crimson/8 border px-4 pb-4"
        >
          <Button
            variant="primary"
            onClick={() => setDeletionExpanded(true)}
            disabled={logoutSubmitting || deletionSubmitting}
          >
            注销账号
          </Button>
        </SettingsSection>

        <AlertDialog.Root
          busy={deletionSubmitting}
          open={deletionExpanded}
          onOpenChange={(open) => {
            if (!open) cancelDeleteAccount();
          }}
        >
          <AlertDialog.Surface
            title="永久注销账号"
            footer={
              <DialogActions>
                <Button
                  variant="secondary"
                  onClick={cancelDeleteAccount}
                  disabled={deletionSubmitting}
                >
                  取消
                </Button>
                <Button
                  variant="primary"
                  onClick={handleDeleteAccount}
                  disabled={
                    !isAccountDeletionConfirmation(deletionConfirmation)
                  }
                  loading={deletionSubmitting}
                  loadingLabel="注销中……"
                >
                  永久注销账号
                </Button>
              </DialogActions>
            }
          >
            <div className="grid gap-4">
              <div className="text-ink-secondary space-y-1 text-sm leading-6">
                <p>当前账号会被永久注销，之后无法恢复。</p>
                <p>即使使用同一邮箱重新注册，也不会自动找回原有角色。</p>
              </div>

              <InputField
                label={`输入“${ACCOUNT_DELETION_CONFIRMATION}”确认`}
                placeholder={ACCOUNT_DELETION_CONFIRMATION}
                value={deletionConfirmation}
                onValueChange={setDeletionConfirmation}
                disabled={deletionSubmitting}
                size="sm"
                labelClassName={settingsLabelClass}
              />

              {deletionMessage ? (
                <SettingsMessage type="error">
                  {deletionMessage}
                </SettingsMessage>
              ) : null}
            </div>
          </AlertDialog.Surface>
        </AlertDialog.Root>
      </div>
      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
