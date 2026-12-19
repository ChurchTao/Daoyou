import { Button, ButtonLink } from '@app/components/design-system/button';
import { PaperSurface } from '@app/components/design-system/paper-surface';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';
import { InkLoadingBar } from '@app/components/ui/InkLoadingBar';
import type { ConnectionState } from '@app/lib/player/sessionShell';

function connectionCopy(connection: ConnectionState) {
  switch (connection.phase) {
    case 'reconnecting':
      return {
        title: '正在重新连接',
        message:
          '与服务器的连接暂时中断，正在自动重试。当前角色进度不会丢失。',
      };
    case 'offline':
      return {
        title: '当前网络已断开',
        message: '网络恢复后会自动重新连接，当前角色进度不会丢失。',
      };
    case 'failed':
      return {
        title: '命盘读取失败',
        message: '服务器暂时无法返回角色状态，请稍后重试。当前角色进度不会丢失。',
      };
    case 'auth-expired':
      return {
        title: '登录状态已失效',
        message: '请重新登录后继续当前道途。',
      };
    default:
      return null;
  }
}

function ConnectionAction({
  connection,
  onRetry,
}: {
  connection: ConnectionState;
  onRetry(): void;
}) {
  if (connection.phase === 'auth-expired') {
    return (
      <ButtonLink variant="primary" href="/login">
        重新登录
      </ButtonLink>
    );
  }
  if (connection.phase === 'offline') {
    return (
      <Button variant="primary" disabled>
        等待网络恢复
      </Button>
    );
  }
  return (
    <Button variant="primary" onClick={onRetry}>
      {connection.phase === 'failed' ? '重新读取' : '立即重试'}
    </Button>
  );
}

export function PlayerSessionConnectionScreen({
  connection,
  onRetry,
}: {
  connection: ConnectionState;
  onRetry(): void;
}) {
  if (connection.phase === 'connecting' || connection.phase === 'online') {
    return <GameLoadingState message="正在连接服务器……" variant="fullscreen" />;
  }
  const copy = connectionCopy(connection);
  if (!copy) {
    return <GameLoadingState message="正在连接服务器……" variant="fullscreen" />;
  }
  const reconnecting = connection.phase === 'reconnecting';
  return (
    <PaperSurface className="app-safe-area-page flex min-h-dvh items-center justify-center">
      <div
        className="w-full max-w-xl p-6"
        role={reconnecting ? 'status' : 'alert'}
        aria-live="polite"
      >
        <p className="text-ink-secondary text-xs tracking-[0.2em]">会话连接</p>
        <h1 className="mt-3 text-xl font-semibold tracking-wide">
          {copy.title}
        </h1>
        <p className="text-ink-secondary mt-3 text-sm leading-7">
          {copy.message}
        </p>
        {reconnecting ? (
          <div className="mt-4">
            <InkLoadingBar size="scene" immediate />
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <ConnectionAction connection={connection} onRetry={onRetry} />
        </div>
      </div>
    </PaperSurface>
  );
}

export function PlayerSessionConnectionBanner({
  connection,
  onRetry,
}: {
  connection: ConnectionState;
  onRetry(): void;
}) {
  if (connection.phase === 'online' || connection.phase === 'connecting') {
    return null;
  }
  const message =
    connection.phase === 'reconnecting'
      ? '连接中断，正在自动重连……'
      : connection.phase === 'offline'
        ? '当前网络已断开，恢复后将自动重连'
        : connection.phase === 'auth-expired'
          ? '登录状态已失效，请重新登录。'
          : '角色状态暂时无法同步，请稍后重新读取。';
  return (
    <PaperSurface
      as="aside"
      role="status"
      aria-live="polite"
      aria-label="会话连接状态"
      className="border-ink-border fixed inset-x-4 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] mx-auto flex max-w-md flex-wrap items-center gap-3 px-4 py-3 text-sm shadow-lg"
    >
      <p className="min-w-0 flex-1">{message}</p>
      {connection.phase !== 'offline' ? (
        <ConnectionAction connection={connection} onRetry={onRetry} />
      ) : null}
    </PaperSurface>
  );
}
