import { Menu } from '@app/components/design-system/menu';
import { Toast } from '@app/components/design-system/toast';
import { Button } from '@app/components/design-system/button';
import { socialRequest } from '@app/components/feature/friends/socialApi';

import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import type { FriendCultivatorSummary } from '@daoyou/contracts/friends';
import { useRef, useState } from 'react';

export function CharacterCardRelationshipActions({
  friend,
  onClose,
}: {
  friend: FriendCultivatorSummary;
  onClose: () => void;
}) {
  const [confirm, setConfirm] = useState<'remove' | 'block' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { add: addToast } = Toast.useToastManager();
  const actionRef = useRef<HTMLButtonElement>(null);
  const actionLabel = confirm === 'block' ? '屏蔽' : '移出';

  function beginConfirmation(action: 'remove' | 'block') {
    setError('');
    setConfirm(action);
  }

  async function confirmAction() {
    if (!confirm || busy) return;
    setBusy(true);
    setError('');
    try {
      await socialRequest(
        confirm === 'block'
          ? `/api/social/blocks/${friend.id}`
          : `/api/friends/${friend.id}`,
        undefined,
        confirm === 'block' ? 'POST' : 'DELETE',
      );
      addToast({
        title: confirm === 'block' ? '已屏蔽道友' : '已移出好友名录',
        type: 'success',
      });
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败，请重试。');
      setBusy(false);
    }
  }

  return (
    <>
      <Menu.Root>
        <Menu.Trigger render={<Button ref={actionRef} variant="secondary" />}>
          关系管理
        </Menu.Trigger>
        <Menu.Surface>
          <Menu.Item onClick={() => beginConfirmation('remove')}>
            移出好友
          </Menu.Item>
          <Menu.Item onClick={() => beginConfirmation('block')}>
            屏蔽道友
          </Menu.Item>
        </Menu.Surface>
      </Menu.Root>
      {confirm && (
        <AlertDialog.Root
          open
          busy={busy}
          onOpenChange={(open) => {
            if (!open) setConfirm(null);
          }}
        >
          <AlertDialog.Surface
            title={confirm === 'block' ? '屏蔽道友' : '移出好友'}
            finalFocus={actionRef}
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
                  onClick={() => void confirmAction()}
                >
                  确认{actionLabel}
                </Button>
              </DialogActions>
            }
          >
            <div className="space-y-3">
              <p>
                确定{actionLabel}「{friend.name}」？
              </p>
              <p>
                {confirm === 'block'
                  ? '屏蔽对方账号后，双方将解除好友关系、停止私聊，并取消未完成的交易。在授师徒关系会结束并释放名额。历史消息与师父绑定记录保留，解除屏蔽后需重新结识。'
                  : '移出后，双方将停止私聊，未完成的交易会取消。历史消息、已有物品和在授师徒关系保留。之后可以重新申请好友。'}
              </p>
            </div>
          </AlertDialog.Surface>
        </AlertDialog.Root>
      )}
    </>
  );
}
