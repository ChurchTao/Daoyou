import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { useCallback, type ReactNode, useState } from 'react';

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
  const [infoDialog] = useState(() => Dialog.createHandle<ReactNode>());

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
        <Dialog.Surface
          title={'天地灵气消耗'}
          footer={
            <DialogActions>
              <Dialog.Close render={<Button variant="secondary" />}>
                {'再想想'}
              </Dialog.Close>
              {confirmLabel != null && (
                <DialogSubmit
                  action={async () => {
                    infoDialog.close();
                    await onConfirm();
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
            <div className="space-y-2 text-sm leading-7">
              <p>{getQiActionConfirmText(actionName, qiCost)}</p>
              {details ? (
                <div className="border-ink/10 mt-3 border-t pt-3">
                  {details}
                </div>
              ) : null}
            </div>
          }
        </Dialog.Surface>,
      );
    },
    [infoDialog],
  );

  return {
    dialogOutlet: (
      <>
        <Dialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </Dialog.Root>
      </>
    ),
    openQiActionConfirm,
  };
}
