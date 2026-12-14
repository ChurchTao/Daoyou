import { Button, ButtonLink } from '@app/components/design-system/button';
import { PublicCharacterCardDialog } from '@app/components/feature/character-card/PublicCharacterCardDialog';

import type { DirectConversationDTO } from '@daoyou/contracts/direct-messages';
import type { FriendCultivatorSummary } from '@daoyou/contracts/friends';
import { useNavigate } from 'react-router';

export function FriendDetailsModal({
  conversation,
  friend,
  onClose,
}: {
  conversation: DirectConversationDTO | null;
  friend?: FriendCultivatorSummary;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const name = conversation?.peer.name ?? friend?.name;
  const targetId = conversation?.peer.cultivatorId ?? friend?.id;
  const cardId = friend && friend.status !== 'active' ? null : targetId;
  const canViewMentorship =
    !!targetId && !!conversation && !conversation.archived;
  const unavailableReason =
    conversation?.unavailableReason ??
    (friend && friend.status !== 'active' ? '这位道友的道途已结束。' : null);
  const fallback = (
    <div className="space-y-1">
      <h2 className="text-xl font-semibold wrap-anywhere">{name}</h2>
      {friend ? (
        <p className="text-ink-secondary text-sm">
          {friend.realm} · {friend.realmStage}
          {friend.title ? ` · ${friend.title}` : ''}
        </p>
      ) : null}
    </div>
  );

  return (
    <PublicCharacterCardDialog
      key={cardId ?? friend?.id}
      id={cardId ?? null}
      fallback={fallback}
      knownFriend={friend}
      closeLabel={conversation ? '返回聊天' : '关闭名片'}
      onClose={onClose}
      actions={
        <>
          {canViewMentorship && (
            <ButtonLink href={`/game/mentorship?target=${targetId}`}>
              师徒结缘
            </ButtonLink>
          )}
          {canViewMentorship && !friend && (
            <Button
              onClick={() => {
                onClose();
                navigate(
                  `/game/friends?chat=${conversation.id}&addFriend=${targetId}`,
                );
              }}
            >
              查看好友关系
            </Button>
          )}
        </>
      }
    >
      {unavailableReason && (
        <p className="text-ink-secondary pt-2 text-sm">{unavailableReason}</p>
      )}
    </PublicCharacterCardDialog>
  );
}
