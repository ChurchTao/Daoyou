import { socialRequest } from '@app/components/feature/friends/socialApi';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import { InkButton } from '@app/components/ui/InkButton';
import type { FriendCultivatorSummary } from '@daoyou/contracts/friends';
import { useLayoutEffect, useRef, useState } from 'react';
import { CharacterCardDialog } from './CharacterCardDialog';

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
  const { pushToast } = useInkUI();
  const confirmationRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLElement>(null);
  const actionLabel = confirm === 'block' ? '屏蔽' : '移出';

  useLayoutEffect(() => {
    if (confirm) {
      confirmationRef.current?.focus();
    } else {
      actionRef.current?.focus();
      actionRef.current = null;
    }
  }, [confirm]);

  function beginConfirmation(action: 'remove' | 'block') {
    const active = document.activeElement;
    if (active instanceof HTMLElement) actionRef.current = active;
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
      pushToast({
        message: confirm === 'block' ? '已屏蔽道友' : '已移出好友名录',
        tone: 'success',
      });
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败，请重试。');
      setBusy(false);
    }
  }

  return (
    <>
      <details className="character-card-management">
        <summary>关系管理</summary>
        <div>
          <InkButton
            variant="secondary"
            onClick={() => beginConfirmation('remove')}
          >
            移出好友
          </InkButton>
          <InkButton
            variant="secondary"
            onClick={() => beginConfirmation('block')}
          >
            屏蔽道友
          </InkButton>
        </div>
      </details>
      {confirm && (
        <CharacterCardDialog
          title={confirm === 'block' ? '屏蔽道友' : '移出好友'}
          closeLabel="取消"
          onClose={() => {
            if (!busy) setConfirm(null);
          }}
          footer={
            <InkButton
              variant="primary"
              pending={busy}
              onClick={() => void confirmAction()}
            >
              确认{actionLabel}
            </InkButton>
          }
        >
          <div
            ref={confirmationRef}
            tabIndex={-1}
            className="space-y-3 text-sm leading-7"
          >
            <p>
              确定{actionLabel}「{friend.name}」？
            </p>
            <p>
              {confirm === 'block'
                ? '屏蔽对方账号后，双方将解除好友关系、停止私聊，并取消未完成的交易。在授师徒关系会结束并释放名额。历史消息与师父绑定记录保留，解除屏蔽后需重新结识。'
                : '移出后，双方将停止私聊，未完成的交易会取消。历史消息、已有物品和在授师徒关系保留。之后可以重新申请好友。'}
            </p>
            {error && (
              <p role="alert" className="text-crimson">
                {error}
              </p>
            )}
          </div>
        </CharacterCardDialog>
      )}
    </>
  );
}
