import { InkModal } from '@app/components/layout/InkModal';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import { InkButton } from '@app/components/ui/InkButton';
import { InkInput } from '@app/components/ui/InkInput';
import { useRef, useState } from 'react';
import {
  adminTransferApi,
  errorMessage,
  type LocalIdentity,
  type TrustedServer,
  type useTransferData,
} from './transfer-api';

export function TransferSettings({
  identity,
  trusted,
}: {
  identity: ReturnType<typeof useTransferData<LocalIdentity>>;
  trusted: ReturnType<typeof useTransferData<TrustedServer[]>>;
}) {
  const { pushToast } = useInkUI();
  const editor = useRef<HTMLDetailsElement>(null);
  const serverIdInput = useRef<HTMLDivElement>(null);
  const [serverId, setServerId] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [toggle, setToggle] = useState<TrustedServer | null>(null);
  const [toggleError, setToggleError] = useState('');
  const matchingServer = trusted.data?.find(
    (server) => server.serverId === serverId.trim(),
  );

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      pushToast({ message: `${label}已复制`, tone: 'success' });
    } catch {
      pushToast({ message: `复制失败，请手动选择${label}`, tone: 'warning' });
    }
  }

  async function save() {
    if (pending || trusted.loading || !serverId.trim() || !publicKey.trim())
      return;
    setPending(true);
    setError('');
    try {
      const server = await adminTransferApi<TrustedServer>('/trusted-servers', {
        serverId: serverId.trim(),
        signingPublicKey: publicKey.trim(),
      });
      trusted.setData((current) => [
        server,
        ...(current ?? []).filter(
          (entry) => entry.serverId !== server.serverId,
        ),
      ]);
      setServerId('');
      setPublicKey('');
      if (editor.current) {
        editor.current.open = false;
        editor.current.querySelector('summary')?.focus();
      }
      pushToast({
        message: `已保存来源服 ${server.serverId}`,
        tone: 'success',
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function updateEnabled() {
    if (!toggle || pending) return;
    setPending(true);
    setToggleError('');
    try {
      const server = await adminTransferApi<TrustedServer>(
        `/trusted-servers/${encodeURIComponent(toggle.serverId)}/enabled`,
        { enabled: !toggle.enabled },
      );
      trusted.setData((current) =>
        current?.map((entry) =>
          entry.serverId === server.serverId ? server : entry,
        ),
      );
      setToggle(null);
      pushToast({
        message: `${server.serverId} 已${server.enabled ? '启用' : '停用'}`,
        tone: 'success',
      });
    } catch (cause) {
      setToggleError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  function edit(server: TrustedServer) {
    setError('');
    setServerId(server.serverId);
    setPublicKey(server.signingPublicKey);
    if (editor.current) editor.current.open = true;
    serverIdInput.current?.querySelector('input')?.focus();
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="border-ink/15 bg-bgpaper/50 min-w-0 rounded-lg border p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="font-heading text-xl">来源服务器白名单</h3>
          <InkButton
            variant="secondary"
            disabled={pending}
            pending={trusted.loading}
            pendingLabel="刷新中…"
            onClick={() => void trusted.refresh()}
          >
            刷新白名单
          </InkButton>
        </div>
        <p className="text-ink-secondary mt-1 text-sm">
          核对来源服的服务器 ID 和 Ed25519
          签名公钥后登记。停用会阻止该服提交新申请和通过待审核申请。
        </p>
        {trusted.error && (
          <p className="text-crimson mt-3 text-sm" role="alert">
            白名单读取失败。{trusted.error}
          </p>
        )}
        {trusted.loading && !trusted.data && (
          <p className="text-ink-secondary mt-3 text-sm" role="status">
            正在读取白名单…
          </p>
        )}
        <details ref={editor} className="border-ink/15 my-4 rounded-md border">
          <summary className="text-ink cursor-pointer px-3 py-3 text-sm font-semibold">
            添加或更新来源服
          </summary>
          <form
            className="border-ink/10 space-y-3 border-t p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div ref={serverIdInput}>
              <InkInput
                label="来源服务器 ID"
                maxLength={160}
                value={serverId}
                onChange={setServerId}
                disabled={pending}
                required
              />
            </div>
            <InkInput
              label="Ed25519 签名公钥（PEM）"
              maxLength={4096}
              multiline
              rows={4}
              className="font-mono text-sm"
              value={publicKey}
              onChange={setPublicKey}
              disabled={pending}
              required
            />
            {matchingServer && (
              <p className="text-ink-secondary text-sm">
                保存将替换该服务器的签名公钥，并启用白名单条目。
              </p>
            )}
            {error && (
              <p className="text-crimson text-sm" role="alert">
                {error}
              </p>
            )}
            <div className="flex justify-end">
              <InkButton
                type="submit"
                variant="primary"
                pending={pending}
                disabled={
                  trusted.loading || !serverId.trim() || !publicKey.trim()
                }
              >
                保存并启用
              </InkButton>
            </div>
          </form>
        </details>

        {trusted.data?.length ? (
          <ul className="divide-ink/10 border-ink/10 divide-y border-t">
            {trusted.data.map((server) => (
              <li key={server.serverId} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold wrap-anywhere">
                      {server.serverId}
                    </p>
                    <p
                      className={
                        server.enabled
                          ? 'text-wood text-sm'
                          : 'text-crimson text-sm'
                      }
                    >
                      {server.enabled ? '已启用' : '已停用'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <InkButton
                      variant="secondary"
                      disabled={pending || trusted.loading}
                      onClick={() => edit(server)}
                    >
                      编辑
                    </InkButton>
                    <InkButton
                      variant="secondary"
                      disabled={pending || trusted.loading}
                      onClick={() => {
                        setToggleError('');
                        setToggle(server);
                      }}
                    >
                      {server.enabled ? '停用' : '启用'}
                    </InkButton>
                  </div>
                </div>
                <details className="mt-1 text-sm">
                  <summary className="text-ink-secondary min-h-9 cursor-pointer py-2">
                    查看签名公钥
                  </summary>
                  <pre className="bg-ink/4 rounded-md p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
                    {server.signingPublicKey}
                  </pre>
                  <InkButton
                    variant="secondary"
                    onClick={() =>
                      void copy(server.signingPublicKey, '签名公钥')
                    }
                  >
                    复制公钥
                  </InkButton>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          trusted.data && (
            <p className="text-ink-secondary text-sm">
              暂无已登记的来源服务器。
            </p>
          )
        )}
      </section>

      <section className="border-ink/15 bg-bgpaper/50 min-w-0 space-y-3 rounded-lg border p-4 sm:p-5">
        <h3 className="font-heading text-xl">本服签名身份</h3>
        {identity.loading && !identity.data && (
          <p className="text-ink-secondary text-sm" role="status">
            正在读取签名身份…
          </p>
        )}
        {identity.error && (
          <div className="space-y-1">
            <p className="text-crimson text-sm" role="alert">
              签名身份读取失败。{identity.error}
            </p>
            <InkButton
              variant="secondary"
              pending={identity.loading}
              onClick={() => void identity.refresh()}
            >
              重试
            </InkButton>
          </div>
        )}
        {identity.data?.enabled === false && (
          <p className="text-ink-secondary text-sm">本服未配置转服签名身份。</p>
        )}
        {identity.data?.enabled && (
          <>
            <p className="text-ink-secondary text-sm">
              其他服务器接收本服转出时，需要在其白名单登记以下身份。
            </p>
            <dl>
              <dt className="text-ink-secondary text-xs">服务器 ID</dt>
              <dd className="mt-1 font-mono text-sm font-semibold wrap-anywhere">
                {identity.data.serverId}
              </dd>
            </dl>
            <pre className="bg-ink/4 rounded-md p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
              {identity.data.signingPublicKey}
            </pre>
            <div className="flex flex-wrap gap-2">
              <InkButton
                variant="secondary"
                onClick={() => {
                  if (identity.data?.enabled)
                    void copy(identity.data.serverId, '服务器 ID');
                }}
              >
                复制服务器 ID
              </InkButton>
              <InkButton
                variant="secondary"
                onClick={() => {
                  if (identity.data?.enabled)
                    void copy(identity.data.signingPublicKey, '签名公钥');
                }}
              >
                复制签名公钥
              </InkButton>
            </div>
          </>
        )}
      </section>

      <InkModal
        isOpen={Boolean(toggle)}
        onClose={() => {
          if (!pending) setToggle(null);
        }}
        manageFocus
        title={toggle?.enabled ? '停用来源服务器' : '启用来源服务器'}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <InkButton disabled={pending} onClick={() => setToggle(null)}>
              返回
            </InkButton>
            <InkButton
              variant="primary"
              pending={pending}
              onClick={() => void updateEnabled()}
            >
              {toggle?.enabled ? '确认停用' : '确认启用'}
            </InkButton>
          </div>
        }
      >
        <p className="font-mono text-sm font-semibold wrap-anywhere">
          {toggle?.serverId}
        </p>
        <p className="mt-2 text-sm">
          {toggle?.enabled
            ? '该服将无法提交新申请，现有待审核申请也无法通过。'
            : '恢复接收该服签发的存档，待审核申请可继续处理。'}
        </p>
        {toggleError && (
          <p className="text-crimson mt-3 text-sm" role="alert">
            {toggleError}
          </p>
        )}
      </InkModal>
    </div>
  );
}
