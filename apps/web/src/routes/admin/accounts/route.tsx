import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField, TextareaField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { AdminList } from '../_components/AdminList';
import { AdminPageHeader } from '../_components/AdminPage';

import { authClient } from '@app/lib/auth/client';
import type {
  AdminAccountBanDuration,
  AdminAccountErrorResponse,
  AdminAccountListItem,
  AdminAccountListResponse,
  AdminAccountModerationResponse,
} from '@daoyou/contracts/admin/accounts';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';

const PAGE_SIZE = 20;

const PROVIDER_LABELS: Record<string, string> = {
  credential: '邮箱密码',
  github: 'GitHub',
};

function formatDateTime(value: string | null): string {
  if (!value) return '暂无';
  return new Date(value).toLocaleString();
}

function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

function isBanExpired(account: AdminAccountListItem): boolean {
  return Boolean(
    account.banned &&
    account.banExpires &&
    new Date(account.banExpires).getTime() <= Date.now(),
  );
}

async function readPayload<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({
    success: false,
    error: '服务器返回了无法解析的响应',
  }))) as T;
}

export default function AdminAccountsPage() {
  const [confirmationDialog] = useState(() =>
    AlertDialog.createHandle<ReactNode>(),
  );
  const { add: addToast } = Toast.useToastManager();
  const sessionState = authClient.useSession();
  const operatorUserId = sessionState.data?.user.id;

  const [accounts, setAccounts] = useState<AdminAccountListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState<'email' | 'name'>('email');
  const [verified, setVerified] = useState<'all' | 'true' | 'false'>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const account = accounts.find((item) => item.userId === selectedId);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [sessionRevokePending, setSessionRevokePending] = useState<Set<string>>(
    new Set(),
  );
  const [revokingUserId, setRevokingUserId] = useState<string | null>(null);
  const [banningUserId, setBanningUserId] = useState<string | null>(null);
  const [banReason, setBanReason] = useState('');
  const [banDuration, setBanDuration] =
    useState<AdminAccountBanDuration>('7_days');
  const [moderatingUserId, setModeratingUserId] = useState<string | null>(null);

  const loadAccounts = useCallback(
    async (signal?: AbortSignal) => {
      await Promise.resolve();
      if (signal?.aborted) return;
      setLoading(true);
      setLoadError(null);

      try {
        const query = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_SIZE),
          searchField,
          verified,
        });
        if (search) query.set('search', search);

        const response = await apiFetch(
          `/api/admin/accounts?${query.toString()}`,
          {
            cache: 'no-store',
            credentials: 'include',
            signal,
          },
        );
        const payload = await readPayload<
          AdminAccountListResponse | AdminAccountErrorResponse
        >(response);

        if (!payload.success) {
          throw new Error(payload.error || '加载账号列表失败');
        }
        if (!response.ok) {
          throw new Error('加载账号列表失败');
        }

        if (signal?.aborted) return;
        const lastPage = Math.max(1, Math.ceil(payload.data.total / PAGE_SIZE));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setAccounts(payload.data.accounts);
        setTotal(payload.data.total);
      } catch (error) {
        if (signal?.aborted) return;
        const message =
          error instanceof Error ? error.message : '加载账号列表失败';
        setLoadError(message);
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [page, search, searchField, verified],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadAccounts(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadAccounts, refreshKey]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const editingAccount = useMemo(
    () => accounts.find((account) => account.userId === editingUserId) ?? null,
    [accounts, editingUserId],
  );

  const resetEmailForm = () => {
    setEditingUserId(null);
    setNewEmail('');
    setConfirmEmail('');
  };

  const resetBanForm = () => {
    setBanningUserId(null);
    setBanReason('');
    setBanDuration('7_days');
  };

  const beginEmailChange = (account: AdminAccountListItem) => {
    resetBanForm();
    setEditingUserId(account.userId);
    setNewEmail('');
    setConfirmEmail('');
  };

  const beginBan = (account: AdminAccountListItem) => {
    resetEmailForm();
    setBanningUserId(account.userId);
    setBanReason('');
    setBanDuration('7_days');
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const nextSearch = searchDraft.trim();
    const shouldForceRefresh = page === 1 && nextSearch === search;
    setPage(1);
    setSearch(nextSearch);
    if (shouldForceRefresh) {
      setRefreshKey((value) => value + 1);
    }
  };

  const changeEmail = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingAccount || saving) return;

    const normalizedEmail = newEmail.trim().toLowerCase();
    const normalizedConfirmation = confirmEmail.trim().toLowerCase();

    if (!normalizedEmail || !normalizedConfirmation) {
      addToast({ title: '请填写并确认新邮箱', type: 'danger' });
      return;
    }
    if (normalizedEmail !== normalizedConfirmation) {
      addToast({ title: '两次输入的新邮箱不一致', type: 'danger' });
      return;
    }
    if (normalizedEmail === editingAccount.email.toLowerCase()) {
      addToast({ title: '新邮箱不能与当前邮箱相同', type: 'danger' });
      return;
    }

    setSaving(true);
    try {
      const response = await apiFetch(
        `/api/admin/accounts/${editingAccount.userId}/change-email`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expectedCurrentEmail: editingAccount.email,
            newEmail: normalizedEmail,
          }),
        },
      );
      const payload = await readPayload<
        | {
            success: true;
            data: {
              userId: string;
              email: string;
              emailVerified: false;
              sessionsRevoked: true;
            };
          }
        | AdminAccountErrorResponse
      >(response);

      if (!payload.success) {
        if (
          payload.code === 'EMAIL_CHANGED_SESSION_REVOKE_FAILED' &&
          payload.partial
        ) {
          setSessionRevokePending((current) => {
            const next = new Set(current);
            next.add(payload.partial!.userId);
            return next;
          });
          closeDetail();
          setRefreshKey((value) => value + 1);
        }
        throw new Error(payload.error || '邮箱改绑失败');
      }
      if (!response.ok) {
        throw new Error('邮箱改绑失败');
      }

      addToast({
        title: '邮箱已改绑为未验证状态，账号现有会话已全部撤销',
        type: 'success',
        timeout: 6000,
      });
      resetEmailForm();

      if (operatorUserId === payload.data.userId) {
        window.location.assign('/login');
        return;
      }

      closeDetail();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '邮箱改绑失败',
        type: 'danger',
        timeout: 6000,
      });
    } finally {
      setSaving(false);
    }
  };

  const revokeSessions = async (userId: string) => {
    if (revokingUserId) return;
    setRevokingUserId(userId);

    try {
      const response = await apiFetch(
        `/api/admin/accounts/${userId}/revoke-sessions`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );
      const payload = await readPayload<
        | { success: true; data: { userId: string; sessionsRevoked: true } }
        | AdminAccountErrorResponse
      >(response);

      if (!payload.success) {
        throw new Error(payload.error || '撤销账号会话失败');
      }
      if (!response.ok) {
        throw new Error('撤销账号会话失败');
      }

      setSessionRevokePending((current) => {
        const next = new Set(current);
        next.delete(userId);
        return next;
      });
      addToast({ title: '账号会话已全部撤销', type: 'success' });

      if (operatorUserId === userId) {
        window.location.assign('/login');
        return;
      }

      closeDetail();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '撤销账号会话失败',
        type: 'danger',
      });
    } finally {
      setRevokingUserId(null);
    }
  };

  const confirmRevokeSessions = (account: AdminAccountListItem) => {
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={'确认强制下线'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={() => revokeSessions(account.userId)}
              onComplete={() => confirmationDialog.close()}
            >
              {'确认下线'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <p className="text-ink-secondary text-sm leading-7">
            将撤销账号“{account.name}”（{account.email}）的全部登录会话。
            {operatorUserId === account.userId
              ? '这是当前管理员账号，操作成功后将返回登录页。'
              : '玩家需要重新登录。'}
          </p>
        }
      </AlertDialog.Surface>,
    );
  };

  const banAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!banningUserId || moderatingUserId) return;

    const account = accounts.find((item) => item.userId === banningUserId);
    const reason = banReason.trim();
    if (!account || !reason) {
      addToast({ title: '请填写封禁原因', type: 'danger' });
      return;
    }

    setModeratingUserId(account.userId);
    try {
      const response = await apiFetch(
        `/api/admin/accounts/${account.userId}/ban`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason,
            duration: banDuration,
          }),
        },
      );
      const payload = await readPayload<
        AdminAccountModerationResponse | AdminAccountErrorResponse
      >(response);

      if (!payload.success) {
        throw new Error(payload.error || '封禁账号失败');
      }
      if (!response.ok) {
        throw new Error('封禁账号失败');
      }

      resetBanForm();
      setSessionRevokePending((current) => {
        const next = new Set(current);
        next.delete(account.userId);
        return next;
      });
      addToast({
        title: '账号已封禁，现有会话已全部撤销',
        type: 'success',
      });
      closeDetail();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '封禁账号失败',
        type: 'danger',
      });
    } finally {
      setModeratingUserId(null);
    }
  };

  const unbanAccount = async (account: AdminAccountListItem) => {
    if (moderatingUserId) return;
    setModeratingUserId(account.userId);

    try {
      const response = await apiFetch(
        `/api/admin/accounts/${account.userId}/unban`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );
      const payload = await readPayload<
        AdminAccountModerationResponse | AdminAccountErrorResponse
      >(response);

      if (!payload.success) {
        throw new Error(payload.error || '解除封禁失败');
      }
      if (!response.ok) {
        throw new Error('解除封禁失败');
      }

      addToast({ title: '账号封禁已解除', type: 'success' });
      closeDetail();
      setRefreshKey((value) => value + 1);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '解除封禁失败',
        type: 'danger',
      });
    } finally {
      setModeratingUserId(null);
    }
  };

  const confirmUnban = (account: AdminAccountListItem) => {
    confirmationDialog.openWithPayload(
      <AlertDialog.Surface
        title={'确认解除封禁'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={() => unbanAccount(account)}
              onComplete={() => confirmationDialog.close()}
            >
              {'确认解封'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <p className="text-ink-secondary text-sm leading-7">
            将允许账号“{account.name}”（{account.email}）重新登录。
          </p>
        }
      </AlertDialog.Surface>,
    );
  };

  const busy = saving || !!moderatingUserId || !!revokingUserId;
  function resetFilters() {
    setSearchDraft('');
    setSearch('');
    setSearchField('email');
    setVerified('all');
    setPage(1);
  }
  function closeDetail() {
    resetEmailForm();
    resetBanForm();
    setSelectedId(null);
  }
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="账号管理"
        description="按邮箱或昵称查询账号，查看活跃角色、会话与登录状态。"
      />
      <form className="flex flex-wrap items-end gap-3" onSubmit={submitSearch}>
        <SelectField
          label="搜索字段"
          size="sm"
          value={searchField}
          onValueChange={(value) => {
            setSearchField(value as 'email' | 'name');
            setPage(1);
          }}
        >
          <SelectOption value="email">邮箱</SelectOption>
          <SelectOption value="name">账号昵称</SelectOption>
        </SelectField>
        <div className="min-w-0 flex-1 basis-48 sm:max-w-80">
          <InputField
            label="搜索内容"
            size="sm"
            value={searchDraft}
            placeholder={
              searchField === 'email' ? '输入邮箱关键字' : '输入账号昵称'
            }
            onValueChange={setSearchDraft}
          />
        </div>
        <SelectField
          label="验证状态"
          size="sm"
          value={verified}
          onValueChange={(value) => {
            setVerified(value as 'all' | 'true' | 'false');
            setPage(1);
          }}
        >
          <SelectOption value="all">全部</SelectOption>
          <SelectOption value="true">已验证</SelectOption>
          <SelectOption value="false">未验证</SelectOption>
        </SelectField>
        <Button type="submit" variant="primary" disabled={loading}>
          查询
        </Button>
        <Button type="button" variant="secondary" onClick={resetFilters}>
          重置
        </Button>
        <Button
          type="button"
          className="ml-auto"
          disabled={loading}
          onClick={() => setRefreshKey((value) => value + 1)}
        >
          刷新
        </Button>
      </form>
      <AdminList
        label="账号"
        total={total}
        page={page}
        pages={totalPages}
        onPageChange={setPage}
        loading={loading}
        error={loadError}
        retry={() => setRefreshKey((v) => v + 1)}
        reset={search || verified !== 'all' ? resetFilters : undefined}
        headings={
          <>
            <th className="w-1/5">账号</th>
            <th>登录邮箱</th>
            <th className="w-28">账号状态</th>
            <th className="w-1/5">活跃角色</th>
            <th className="w-24">会话</th>
            <th className="w-20">操作</th>
          </>
        }
      >
        {accounts.map((item) => (
          <tr
            key={item.userId}
            className="max-md:grid-cols-[minmax(0,1fr)_auto_auto]"
          >
            <td className="font-semibold wrap-anywhere">
              {item.name}
              {item.userId === operatorUserId && (
                <span className="text-ink-secondary text-xs">（本人）</span>
              )}
            </td>
            <td className="break-all max-md:col-span-full max-md:row-start-2">
              {item.email}
              <p className="text-ink-secondary text-xs">
                {item.emailVerified ? '已验证' : '未验证'}
              </p>
            </td>
            <td>
              <AccountStatus account={item} />
              {sessionRevokePending.has(item.userId) && (
                <p className="text-crimson text-xs">待重试下线</p>
              )}
            </td>
            <td className="wrap-anywhere max-md:col-span-2 max-md:row-start-3">
              {item.activeCultivator?.name || '无活跃角色'}
            </td>
            <td className="font-mono max-md:row-start-3">
              {item.activeSessionCount}
              <span className="md:hidden"> 会话</span>
            </td>
            <td className="max-md:col-start-3 max-md:row-start-1">
              <Button
                aria-label={`查看账号：${item.name}`}
                onClick={() => setSelectedId(item.userId)}
              >
                查看
              </Button>
            </td>
          </tr>
        ))}
      </AdminList>
      {account && (
        <Drawer.Root
          open
          busy={busy}
          onOpenChange={(open) => {
            if (!open) closeDetail();
          }}
        >
          <Drawer.Surface title="账号详情" size="md">
            <div className="space-y-5 wrap-anywhere">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-semibold">{account.name}</h3>
                  <AccountStatus account={account} />
                </div>
                <p>
                  {account.email} ·{' '}
                  {account.emailVerified ? '已验证' : '未验证'}
                </p>
                <p className="text-ink-secondary font-mono text-xs">
                  {account.userId}
                </p>
              </div>
              {account.banned && (
                <div className="text-crimson text-sm">
                  <p>封禁原因：{account.banReason || '未填写'}</p>
                  <p>
                    {account.banExpires
                      ? `截止：${formatDateTime(account.banExpires)}`
                      : '期限：永久'}
                  </p>
                </div>
              )}
              <dl className="border-ink/15 [&>dt]:text-ink-secondary grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 border-y py-4 text-sm">
                <dt>活跃角色</dt>
                <dd>
                  {account.activeCultivator
                    ? `${account.activeCultivator.name} · ${account.activeCultivator.realm}${account.activeCultivator.realmStage}`
                    : '无活跃角色'}
                </dd>
                {account.activeCultivator && (
                  <>
                    <dt>最近活跃</dt>
                    <dd className="font-mono">
                      {formatDateTime(account.activeCultivator.lastActiveAt)}
                    </dd>
                  </>
                )}
                <dt>登录方式</dt>
                <dd>
                  {account.providers.map(providerLabel).join('、') || '暂无'}
                </dd>
                <dt>有效会话</dt>
                <dd className="font-mono">{account.activeSessionCount}</dd>
                <dt>最近会话</dt>
                <dd className="font-mono">
                  {formatDateTime(account.lastSessionAt)}
                </dd>
                <dt>注册时间</dt>
                <dd className="font-mono">
                  {formatDateTime(account.createdAt)}
                </dd>
              </dl>
              {editingUserId === account.userId ? (
                <form
                  className="space-y-4"
                  onSubmit={(event) => void changeEmail(event)}
                >
                  <div>
                    <h3 className="text-ink text-lg font-semibold">
                      改绑登录邮箱
                    </h3>
                    <p className="text-ink-secondary mt-2 text-sm leading-7">
                      目标账号：{account.name}（{account.email}）。
                      提交后新邮箱将标记为未验证，全部现有会话会被撤销，本工具不会主动发信，玩家下次使用新邮箱登录时需完成验证。
                    </p>
                  </div>
                  <div className="grid gap-4">
                    <InputField
                      label="新邮箱"
                      type="email"
                      value={newEmail}
                      disabled={saving}
                      placeholder="player@example.com"
                      onValueChange={setNewEmail}
                    />
                    <InputField
                      label="再次确认新邮箱"
                      type="email"
                      value={confirmEmail}
                      disabled={saving}
                      placeholder="再次输入完整新邮箱"
                      onValueChange={setConfirmEmail}
                    />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" variant="primary" disabled={saving}>
                      {saving ? '改绑中...' : '确认改绑并下线'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving}
                      onClick={resetEmailForm}
                    >
                      取消
                    </Button>
                  </div>
                </form>
              ) : banningUserId === account.userId ? (
                <form
                  className="space-y-4"
                  onSubmit={(event) => void banAccount(event)}
                >
                  <div>
                    <h3 className="text-crimson text-lg font-semibold">
                      封禁账号
                    </h3>
                    <p className="text-ink-secondary mt-2 text-sm leading-7">
                      目标账号：{account.name}（{account.email}）。
                      封禁后玩家将无法登录，当前全部登录会话也会立即撤销。
                    </p>
                  </div>
                  <div className="grid gap-4">
                    <TextareaField
                      label="封禁原因"
                      value={banReason}

                      rows={3}
                      disabled={moderatingUserId === account.userId}
                      placeholder="填写运营封禁原因（最多 500 字）"
                      hint={`${banReason.length}/500`}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setBanReason(value.slice(0, 500));
                      }}
                    />
                    <SelectField
                      label="封禁期限"
                      value={banDuration}
                      disabled={moderatingUserId === account.userId}
                      onValueChange={(value) =>
                        setBanDuration(value as AdminAccountBanDuration)
                      }
                    >
                      <SelectOption value="1_day">1 天</SelectOption>
                      <SelectOption value="7_days">7 天</SelectOption>
                      <SelectOption value="30_days">30 天</SelectOption>
                      <SelectOption value="permanent">永久</SelectOption>
                    </SelectField>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={
                        moderatingUserId === account.userId || !banReason.trim()
                      }
                    >
                      {moderatingUserId === account.userId
                        ? '封禁中...'
                        : '确认封禁并下线'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={moderatingUserId === account.userId}
                      onClick={resetBanForm}
                    >
                      取消
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    disabled={
                      saving ||
                      Boolean(revokingUserId) ||
                      Boolean(moderatingUserId)
                    }
                    onClick={() => beginEmailChange(account)}
                  >
                    改绑邮箱
                  </Button>
                  <Button
                    variant={
                      sessionRevokePending.has(account.userId)
                        ? 'primary'
                        : 'secondary'
                    }
                    disabled={busy}
                    onClick={() =>
                      sessionRevokePending.has(account.userId)
                        ? void revokeSessions(account.userId)
                        : confirmRevokeSessions(account)
                    }
                  >
                    {revokingUserId === account.userId
                      ? '下线中...'
                      : sessionRevokePending.has(account.userId)
                        ? '重试下线'
                        : '强制下线'}
                  </Button>
                  {account.banned ? (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => confirmUnban(account)}
                    >
                      {moderatingUserId === account.userId
                        ? '解封中...'
                        : '解除封禁'}
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={
                        account.userId === operatorUserId ||
                        Boolean(moderatingUserId)
                      }
                      onClick={() => beginBan(account)}
                    >
                      {account.userId === operatorUserId
                        ? '不可封禁本人'
                        : '封禁账号'}
                    </Button>
                  )}
                </div>
              )}
              <AlertDialog.Root handle={confirmationDialog}>
                {({ payload }) => payload}
              </AlertDialog.Root>
            </div>
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </div>
  );
}

function AccountStatus({ account }: { account: AdminAccountListItem }) {
  if (!account.banned) return <StatusLabel tone="good">正常</StatusLabel>;
  const expired = isBanExpired(account);
  return (
    <StatusLabel tone={expired ? 'neutral' : 'bad'}>
      {expired ? '封禁已过期' : '已封禁'}
    </StatusLabel>
  );
}
