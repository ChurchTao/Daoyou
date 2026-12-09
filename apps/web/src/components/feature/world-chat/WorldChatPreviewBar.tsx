import { Badge, CountBadge } from '@app/components/design-system/badge';
import Link from '@app/components/router/AppLink';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useStory } from '@app/lib/story/useStory';
import { storyGateOpen } from '@daoyou/game-domain/story/gates';
import { useWorldChatFeedModel } from './useWorldChatFeedModel';
import { getWorldChatMessageBody } from './worldChatSummary';

export function WorldChatPreviewBar() {
  const { latestMessage, newMessageCount, isWorldChatRoute } =
    useWorldChatFeedModel();

  // 新手期主线还没把世界传音交到玩家手里，底栏先不露出来。
  const story = useStory();
  const unlocked = story.story?.unlocked;

  if (isWorldChatRoute || !storyGateOpen(unlocked, 'world-chat')) {
    return null;
  }

  const previewBody = latestMessage
    ? getWorldChatMessageBody(latestMessage)
    : '暂无新声';
  const sender = latestMessage?.senderName ?? '万界频道';
  const channelLabel = latestMessage?.channel === 'system' ? '系统' : '世界';

  return (
    <div className="battle-dock border-battle-rule-strong border-t border-dashed">
      <div className="mx-auto max-w-5xl py-1.5 pr-[max(env(safe-area-inset-right),0.75rem)] pl-[max(env(safe-area-inset-left),0.75rem)] md:pr-[max(env(safe-area-inset-right),1.5rem)] md:pl-[max(env(safe-area-inset-left),1.5rem)]">
        <Link
          href={`/game/world-chat${latestMessage ? `?channel=${latestMessage.channel}` : ''}`}
          className="hover:text-crimson flex w-full items-center gap-2 px-0 py-1.5 text-left transition"
        >
          <GameIcon value="🔔" className="text-sm" />
          <div className="min-w-0 flex-1 truncate text-sm leading-6">
            {latestMessage ? (
              <Badge className="mr-1">{channelLabel}</Badge>
            ) : null}
            <span className="text-battle-muted">{sender}：</span>
            <span className="text-ink">{previewBody}</span>
          </div>
          <CountBadge
            count={newMessageCount}
            aria-label={`${newMessageCount}条新传音`}
          />
          <span className="text-battle-muted shrink-0 text-sm whitespace-nowrap">
            [查看]
          </span>
        </Link>
      </div>
    </div>
  );
}
