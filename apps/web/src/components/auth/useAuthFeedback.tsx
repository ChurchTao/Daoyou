import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { Button } from '@app/components/design-system/button';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { useState, type ReactNode } from 'react';

interface AuthDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string | null;
  cancelLabel?: string | null;
  onConfirm?: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
}

export function useAuthFeedback() {
  const [infoDialog] = useState(() => Dialog.createHandle<ReactNode>());

  const showDialog = ({
    title,
    message,
    confirmLabel = '收起',
    cancelLabel = null,
    onConfirm,
    onCancel,
  }: AuthDialogOptions) =>
    infoDialog.openWithPayload(
      <Dialog.Surface
        title={title}
        footer={
          <DialogActions>
            {cancelLabel != null && (
              <Button
                variant="secondary"
                onClick={async () => {
                  await onCancel?.();
                  infoDialog.close();
                }}
              >
                {cancelLabel}
              </Button>
            )}
            {confirmLabel != null &&
              (onConfirm ? (
                <DialogSubmit
                  action={onConfirm}
                  onComplete={() => infoDialog.close()}
                >
                  {confirmLabel}
                </DialogSubmit>
              ) : (
                <Dialog.Close render={<Button variant="secondary" />}>
                  {confirmLabel}
                </Dialog.Close>
              ))}
          </DialogActions>
        }
      >
        {<p className="leading-7">{message}</p>}
      </Dialog.Surface>,
    );

  const showErrorDialog = (message: string, title = '未能完成') =>
    showDialog({
      title,
      message,
    });

  return {
    dialogOutlet: (
      <>
        <Dialog.Root handle={infoDialog}>
          {({ payload }) => payload}
        </Dialog.Root>
      </>
    ),
    showDialog,
    showErrorDialog,
  };
}
