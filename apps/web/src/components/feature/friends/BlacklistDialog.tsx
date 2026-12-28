import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { TextareaField } from '@app/components/design-system/input';
import { Toast } from '@app/components/design-system/toast';
import { BLACKLIST_REASON_LIMIT } from '@daoyou/contracts/social';
import { useState } from 'react';
import { socialRequest } from './socialApi';

export function BlacklistDialog({
  target,
  onClose,
  onBlocked,
}: {
  target: { id: string; name: string };
  onClose: () => void;
  onBlocked: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { add: addToast } = Toast.useToastManager();

  async function block() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await socialRequest(`/api/social/blacklist/${target.id}`, {
        reason: reason.trim(),
      });
      addToast({
        title: `已将「${target.name}」记入断缘录`,
        type: 'success',
      });
      onBlocked();
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败，请重试。');
      setBusy(false);
    }
  }

  return (
    <AlertDialog.Root
      open
      busy={busy}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialog.Surface
        title="断绝"
        footer={
          <DialogActions>
            {error && (
              <p role="alert" className="text-crimson basis-full text-sm">
                {error}
              </p>
            )}
            <AlertDialog.Close render={<Button variant="secondary" />}>
              取消
            </AlertDialog.Close>
            <Button
              variant="primary"
              loading={busy}
              onClick={() => void block()}
            >
              确认断绝
            </Button>
          </DialogActions>
        }
      >
        <div className="space-y-3">
          <p>
            断绝后，「{target.name}
            」将无法查看你的世界与宗门发言、组队招募及灵石红包。
          </p>
          <p className="text-ink-secondary text-sm">
            按账号生效，不影响好友、师徒关系与交易。
          </p>
          <TextareaField
            aria-label="恶行记录"
            placeholder="恶行记录"
            maxLength={BLACKLIST_REASON_LIMIT}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
            hint={
              <span className="flex justify-between gap-2">
                <span>选填，仅自己可见</span>
                <span className="font-mono">
                  {reason.length}/{BLACKLIST_REASON_LIMIT}
                </span>
              </span>
            }
          />
        </div>
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}
