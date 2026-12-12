import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { useCallback, useState, type ReactNode } from 'react';

export const QI_INSUFFICIENT_FRIENDLY_MESSAGE =
  '天地灵气不足，待自然恢复或使用恢复符箓后再试。';

export function getQiActionConfirmText(actionName: string, qiCost: number) {
  return `本次${actionName}将消耗 ${qiCost} 天地灵气。`;
}

export function getQiErrorMessage(
  payload: { error?: string; message?: string } | null | undefined,
  fallback: string,
) {
  if (payload?.error === 'QI_INSUFFICIENT') {
    return QI_INSUFFICIENT_FRIENDLY_MESSAGE;
  }
  return payload?.message || payload?.error || fallback;
}

export function normalizeQiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    if (error.message === 'QI_INSUFFICIENT') {
      return QI_INSUFFICIENT_FRIENDLY_MESSAGE;
    }
    return error.message;
  }
  return fallback;
}

export function useQiActionConfirm() {
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());

  const openQiActionConfirm = useCallback(
    ({
      actionName,
      qiCost,
      confirmLabel,
      details,
      onConfirm,
    }: {
      actionName: string;
      qiCost: number;
      confirmLabel: string;
      details?: ReactNode;
      onConfirm: () => void | Promise<void>;
    }) => {
      infoDialog.openWithPayload(
        <AlertDialog.Surface
          title={'天地灵气消耗'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                {'取消'}
              </AlertDialog.Close>
              {confirmLabel != null && (
                <DialogSubmit
                  action={() => {
                    // 后续由炼丹、闭关或秘境工作区接管耗时操作及进度。
                    infoDialog.close();
                    return onConfirm();
                  }}
                  onComplete={() => infoDialog.close()}
                  loadingLabel={'行功中……'}
                >
                  {confirmLabel}
                </DialogSubmit>
              )}
            </DialogActions>
          }
        >
          {
            <div className="space-y-2">
              <p>{getQiActionConfirmText(actionName, qiCost)}</p>
              {details ? (
                <div className="border-ink/10 mt-3 border-t pt-3">
                  {details}
                </div>
              ) : null}
            </div>
          }
        </AlertDialog.Surface>,
      );
    },
    [infoDialog],
  );

  return {
    dialogOutlet: (
      <>
        <AlertDialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </AlertDialog.Root>
      </>
    ),
    openQiActionConfirm,
  };
}
