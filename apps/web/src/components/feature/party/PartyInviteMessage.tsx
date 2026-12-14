import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { socialRequest } from '@app/components/feature/friends/socialApi';

import type {
  DirectMessageDTO,
  DirectPartyInvite,
} from '@daoyou/contracts/direct-messages';
import { useEffect, useState } from 'react';
import { useParty } from './useParty';

export function PartyInviteMessage({
  message,
  invite,
  canAccept,
  onAccepted,
}: {
  message: DirectMessageDTO;
  invite: DirectPartyInvite;
  canAccept: boolean;
  onAccepted: (message: DirectMessageDTO) => void;
}) {
  const { value, refresh, openParty } = useParty();
  const [expired, setExpired] = useState(() => invite.expiresAt <= Date.now());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (invite.accepted || expired) return;
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, invite.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [invite.expiresAt, invite.accepted, expired]);
  async function accept() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const result = await socialRequest<{ message: DirectMessageDTO }>(
        `/api/direct-messages/conversations/${message.conversationId}/messages/${message.id}/accept-party-invite`,
        {},
      );
      onAccepted(result.message);
      refresh();
      openParty();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '加入队伍失败');
    } finally {
      setPending(false);
    }
  }
  const status = invite.accepted
    ? '已接受邀请'
    : expired
      ? '邀请已过期'
      : message.mine
        ? '已发送邀请'
        : !canAccept
          ? '当前会话仅可查阅'
          : value?.party?.id === invite.partyId && !value.roleMismatch
            ? '已在队中'
            : value?.party
              ? '离开当前队伍后可加入'
              : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <strong className="text-sm">组队邀请</strong>
      {status ? (
        <StatusLabel tone={invite.accepted ? 'good' : 'neutral'}>
          {status}
        </StatusLabel>
      ) : (
        <Button
          variant="primary"
          className="min-h-11"
          loading={pending}
          disabled={pending}
          onClick={() => void accept()}
        >
          加入队伍
        </Button>
      )}
      {error && (
        <span className="text-crimson basis-full text-sm" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
