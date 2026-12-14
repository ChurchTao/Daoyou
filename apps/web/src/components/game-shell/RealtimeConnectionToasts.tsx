import { Toast } from '@app/components/design-system/toast';
import {
  REALTIME_BLOCK_MESSAGES,
  realtimeClient,
  type RealtimeBlock,
} from '@app/lib/realtime/realtimeClient';
import type { RealtimeChannel } from '@daoyou/contracts/realtime';
import { useEffect, useRef, useState } from 'react';
import { REALTIME_CHANNEL_META } from './realtimeStatusView';

export function RealtimeConnectionToasts() {
  const { add: addToast } = Toast.useToastManager();
  const [notice, setNotice] = useState<{
    reason: RealtimeBlock;
    canReplace: boolean;
  } | null>(null);
  const seenOnline = useRef<Record<RealtimeChannel, boolean>>({
    'world-chat': false,
    'player-state': false,
    'arena-room': false,
    social: false,
  });
  const disconnectToastActive = useRef(false);
  const restoreToastActive = useRef(false);

  useEffect(() => {
    return realtimeClient.subscribeStatus((next) => {
      if (next.block) {
        const reason = next.block;
        setNotice((prev) =>
          prev?.reason === reason && prev.canReplace === next.canReplace
            ? prev
            : { reason, canReplace: next.canReplace },
        );
        disconnectToastActive.current = true;
        restoreToastActive.current = false;
        return;
      }
      setNotice(null);
      let hasEnabledOfflineChannel = false;
      let hasEnabledOnlineChannel = false;
      let hasSeenAnyOnline = false;
      let hasBlockedChannel = false;

      for (const channel of Object.keys(
        REALTIME_CHANNEL_META,
      ) as RealtimeChannel[]) {
        const channelStatus = next.channels[channel];
        if (!channelStatus.enabled) {
          continue;
        }

        if (channelStatus.state === 'online') {
          hasEnabledOnlineChannel = true;
          seenOnline.current[channel] = true;
        }
        hasSeenAnyOnline = hasSeenAnyOnline || seenOnline.current[channel];

        if (
          channelStatus.state === 'reconnecting' ||
          channelStatus.state === 'offline' ||
          channelStatus.state === 'blocked'
        ) {
          hasEnabledOfflineChannel = true;
          hasBlockedChannel =
            hasBlockedChannel || channelStatus.state === 'blocked';
        }
      }

      if (hasSeenAnyOnline && hasEnabledOfflineChannel) {
        restoreToastActive.current = false;
        if (!disconnectToastActive.current) {
          disconnectToastActive.current = true;
          addToast({
            title: hasBlockedChannel
              ? '实时功能暂不可用'
              : '实时功能连接中断，正在重连',
            type: hasBlockedChannel ? 'danger' : 'warning',
            timeout: 3600,
          });
        }
        return;
      }

      if (disconnectToastActive.current && hasEnabledOnlineChannel) {
        disconnectToastActive.current = false;
        if (!restoreToastActive.current) {
          restoreToastActive.current = true;
          addToast({
            title: '实时功能连接已恢复',
            type: 'success',
            timeout: 2600,
          });
        }
        return;
      }

      if (!hasEnabledOfflineChannel) {
        restoreToastActive.current = false;
      }
    });
  }, [addToast]);

  if (!notice) return null;
  return (
    <aside
      aria-label="实时连接提示"
      className="bg-paper text-ink border-ink-border fixed inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg"
    >
      <p role="status" className="flex-1">
        {REALTIME_BLOCK_MESSAGES[notice.reason]}
        {notice.canReplace && '继续将断开此账号的一个旧页面。'}
      </p>
      <button
        type="button"
        className="text-crimson shrink-0 font-semibold"
        onClick={() => realtimeClient.resumeHere()}
      >
        {notice.canReplace ? '在此页继续' : '重试连接'}
      </button>
    </aside>
  );
}
