import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { useBeforeUnload, useBlocker } from 'react-router';

export function AdminUnsavedChanges({
  dirty,
  busy,
  onReturn,
  cancelReturn,
}: {
  dirty: boolean;
  busy: boolean;
  onReturn?: () => void;
  cancelReturn?: () => void;
}) {
  const blocker = useBlocker(dirty || busy);
  useBeforeUnload((event) => {
    if (dirty || busy) event.preventDefault();
  });
  function stay() {
    if (blocker.state === 'blocked') blocker.reset();
    cancelReturn?.();
  }
  return (
    <AlertDialog.Root
      open={!!onReturn || blocker.state === 'blocked'}
      onOpenChange={(open) => {
        if (!open) stay();
      }}
    >
      <AlertDialog.Surface
        title={busy ? '正在保存' : '放弃未保存的修改？'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {busy ? '知道了' : '继续编辑'}
            </AlertDialog.Close>
            {!busy && (
              <Button
                variant="primary"
                onClick={() => {
                  if (blocker.state === 'blocked') blocker.proceed();
                  else onReturn?.();
                }}
              >
                放弃修改
              </Button>
            )}
          </DialogActions>
        }
      >
        {busy ? '请等待保存完成后再离开。' : '离开后，本次未保存的内容将丢失。'}
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}
