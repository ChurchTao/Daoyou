import { Button, ButtonLink } from '@app/components/design-system/button';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { PaperSurface } from '@app/components/design-system/paper-surface';
import {
  getApkUpdate,
  setApkUpdate,
  subscribeApkUpdate,
} from '@app/lib/apkUpdateStore';
import { apkUrl, checkForApkUpdate } from '@app/lib/platform';
import { useSyncExternalStore, type ReactNode } from 'react';

export function AndroidUpdateGate({ children }: { children: ReactNode }) {
  const { current, latest, prompt, required, checking, message } =
    useSyncExternalStore(subscribeApkUpdate, getApkUpdate);
  if (required) {
    return (
      <PaperSurface className="app-safe-area-page flex min-h-dvh items-center justify-center">
        <div className="max-w-md space-y-4 p-6">
          <h1 className="text-ink text-xl font-semibold">客户端版本过低</h1>
          <p className="text-ink-secondary">
            当前版本 <span className="font-mono">{current}</span>
            ，请下载并安装最新版后继续游戏。
          </p>
          <DialogActions>
            <Button
              disabled={checking}
              onClick={() => void checkForApkUpdate()}
            >
              {checking ? '检查中…' : '重新检查'}
            </Button>
            <ButtonLink href={apkUrl} variant="primary">
              下载最新版
            </ButtonLink>
          </DialogActions>
          {message && (
            <p role="status" className="text-ink-secondary text-sm">
              {message}
            </p>
          )}
        </div>
      </PaperSurface>
    );
  }
  return (
    <>
      {children}
      {latest && prompt && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open) setApkUpdate({ prompt: false });
          }}
        >
          <Dialog.Surface
            title="发现客户端新版本"
            footer={
              <DialogActions>
                <Dialog.Close render={<Button variant="secondary" />}>
                  暂不更新
                </Dialog.Close>
                <ButtonLink
                  href={apkUrl}
                  variant="primary"
                  onClick={() => setApkUpdate({ prompt: false })}
                >
                  立即下载
                </ButtonLink>
              </DialogActions>
            }
          >
            <p>
              当前版本 <span className="font-mono">{current}</span>，可更新至{' '}
              <span className="font-mono">{latest.versionName}</span>。
            </p>
            {latest.releaseNotes.length > 0 && (
              <ul className="text-ink-secondary mt-2 list-disc space-y-1 pl-5 text-sm">
                {latest.releaseNotes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            )}
          </Dialog.Surface>
        </Dialog.Root>
      )}
    </>
  );
}
