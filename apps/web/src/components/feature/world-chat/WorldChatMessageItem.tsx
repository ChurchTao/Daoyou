import { Badge } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { CharacterCardTrigger } from '@app/components/feature/character-card/CharacterCardTrigger';
import { ChatMessageFrame } from '@app/components/feature/chat/ChatMessageFrame';
import { ChatShowcaseMessage } from '@app/components/feature/chat/ChatShowcaseMessage';
import { partyInviteHref } from '@app/components/feature/party/partyWorkspaceApi';
import { GameIcon } from '@app/components/ui/GameIcon';

import { cn } from '@app/lib/cn';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import { redPacketRealmLabel } from '@daoyou/constants/realms';
import type { WorldChatMessageDTO } from '@daoyou/contracts/world-chat';
import { huntEventById, huntMapHref } from '@daoyou/game-rules/hunts';
import { memo } from 'react';
import { Link } from 'react-router';

function renderTextMessage(message: WorldChatMessageDTO): string {
  const payloadText =
    typeof message.payload === 'object' &&
    message.payload &&
    'text' in message.payload &&
    typeof message.payload.text === 'string'
      ? message.payload.text
      : '';
  return message.textContent || payloadText;
}

interface WorldChatMessageItemProps {
  message: WorldChatMessageDTO;
  compact?: boolean;
  onSelectFriend?: (cultivatorId: string) => void;
  onReply?: (message: WorldChatMessageDTO) => void;
  onLocateReply?: (messageId: string) => void;
  onSelectRedPacket?: (packetId: string) => void;
  worldClearSequence?: number;
  grouped?: boolean;
  highlighted?: boolean;
  claimed?: boolean;
  readOnly?: boolean;
  onModerateSender?: (message: WorldChatMessageDTO) => void;
}

export const WorldChatMessageItem = memo(function WorldChatMessageItem({
  message,
  onSelectFriend,
  onReply,
  onLocateReply,
  onSelectRedPacket,
  worldClearSequence = 0,
  grouped = false,
  highlighted = false,
  claimed = false,
  readOnly = false,
  onModerateSender,
}: WorldChatMessageItemProps) {
  const cultivator = useCultivatorIdentity(!readOnly).data?.cultivator;
  if (
    message.sequence === worldClearSequence &&
    message.messageType === 'world_clear'
  ) {
    return (
      <p
        data-message-id={message.id}
        className="text-ink-secondary flex items-baseline justify-center gap-2 py-3 text-sm"
      >
        <time dateTime={message.createdAt} className="font-mono text-xs">
          {new Date(message.createdAt).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
        <span>此前消息已由系统清屏</span>
      </p>
    );
  }
  const replyAvailability =
    message.reply?.sequence !== undefined &&
    message.reply.sequence < worldClearSequence
      ? 'hidden'
      : message.reply?.availability;
  const isSystemSender =
    message.messageType === 'world_clear' ||
    message.messageType === 'system_notice' ||
    message.channel === 'system' ||
    (message.senderCultivatorId === null &&
      message.senderName === '修仙界传闻');
  const isOwn = message.senderCultivatorId === cultivator?.id;
  const senderTitle = isOwn ? cultivator?.title : message.senderTitle;
  const packet =
    message.messageType === 'red_packet' && 'packet' in message.payload
      ? message.payload.packet
      : null;

  const huntEventId =
    message.messageType === 'hunt_rumor' &&
    'eventId' in message.payload &&
    typeof message.payload.eventId === 'string'
      ? message.payload.eventId
      : undefined;
  const hunt =
    message.channel === 'system' && huntEventId
      ? huntEventById(huntEventId)
      : undefined;
  const payload = message.payload;
  const recruit =
    'version' in payload &&
    payload.version === 1 &&
    'text' in payload &&
    typeof payload.text === 'string'
      ? message.messageType === 'party_recruit' &&
        'partyId' in payload &&
        'recruitmentId' in payload
        ? {
            text: payload.text,
            href: partyInviteHref(payload.partyId, {
              kind: 'public',
              recruitmentId: payload.recruitmentId,
            }),
          }
        : message.messageType === 'hunt_recruit' && 'teamId' in payload
          ? {
              text: payload.text,
              href: isOwn
                ? '/game/hunt-team'
                : partyInviteHref(payload.teamId, {
                    kind: 'hunt',
                    eventId: payload.eventId ?? null,
                  }),
            }
          : null
      : null;
  return (
    <>
      <ChatMessageFrame
        messageId={message.id}
        senderName={message.senderName}
        senderPortrait={isOwn ? cultivator : message.senderPortrait}
        createdAt={message.createdAt}
        own={isOwn}
        grouped={grouped}
        highlighted={highlighted}
        system={isSystemSender}
        ownBackground={!packet}
        sender={
          isSystemSender ? (
            <>
              <span className="text-wood font-semibold">
                {message.senderName}
              </span>
              <Badge tone="info">天道</Badge>
            </>
          ) : onModerateSender ? (
            <button
              type="button"
              className="min-w-0 truncate text-left font-semibold underline-offset-2 hover:underline"
              onClick={() => onModerateSender(message)}
              aria-label={`管理${message.senderName}的发言权限`}
            >
              {message.senderName}
              {senderTitle ? ` 「${senderTitle}」` : ''}
            </button>
          ) : message.senderCultivatorId ? (
            <CharacterCardTrigger
              id={message.senderCultivatorId}
              name={message.senderName}
              onSelectFriend={isOwn ? undefined : onSelectFriend}
            >
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="max-w-full shrink-0 truncate font-semibold">
                  {message.senderName}
                </span>
                {senderTitle ? (
                  <span className="text-ink-secondary min-w-0 truncate text-xs">
                    「{senderTitle}」
                  </span>
                ) : null}
              </span>
            </CharacterCardTrigger>
          ) : (
            <span
              className="min-w-0 truncate font-semibold"
              title={`${message.senderName} · ${message.senderRealm}${message.senderRealmStage}`}
            >
              {message.senderName}
            </span>
          )
        }
        trailing={
          !isSystemSender ? (
            <>
              {onModerateSender ? (
                <Button
                  className="min-h-9 px-1 text-sm"
                  variant="secondary"
                  onClick={() => onModerateSender(message)}
                >
                  管理
                </Button>
              ) : null}
              {onReply ? (
                <Button
                  className="-my-2 min-h-11 px-1 text-sm md:my-0 md:min-h-7 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
                  variant="secondary"
                  onClick={() => onReply(message)}
                >
                  回复
                </Button>
              ) : null}
            </>
          ) : null
        }
        beforeBody={
          message.reply ? (
            <button
              type="button"
              disabled={replyAvailability !== 'available'}
              className="border-teal bg-ink/4 text-ink-secondary mb-1.5 block w-full min-w-0 border-l-2 px-2.5 py-1.5 text-left text-sm disabled:cursor-default"
              onClick={() => onLocateReply?.(message.reply!.messageId)}
            >
              <span className="text-teal mr-2">{message.reply.senderName}</span>
              <span className="block truncate">
                {replyAvailability === 'hidden'
                  ? '原消息不可见'
                  : replyAvailability === 'expired'
                    ? '原消息已过期'
                    : message.reply.summary}
              </span>
            </button>
          ) : null
        }
        onBodyClick={(event) => {
          if (
            message.messageType === 'text' &&
            !isSystemSender &&
            !grouped &&
            !(
              event.target instanceof Element &&
              event.target.closest('a,button')
            ) &&
            !window.getSelection()?.toString()
          )
            onReply?.(message);
        }}
      >
        {packet ? (
          <button
            type="button"
            className={cn(
              'border-crimson/30 block w-full max-w-xs border text-left',
              packet.status === 'open'
                ? 'bg-crimson/90 text-on-crimson'
                : 'bg-crimson/8 text-ink-secondary',
            )}
            onClick={() => onSelectRedPacket?.(packet.id)}
          >
            <div className="flex items-center gap-3 px-4 py-4">
              <GameIcon value="🧧" className="text-3xl" />
              <div className="min-w-0">
                <p className="break-words">{packet.greeting}</p>
                <p className="mt-1 text-sm opacity-80">
                  {packet.mode === 'equal' ? '等额' : '拼手气'} ·{' '}
                  <span className="font-mono">{packet.count}</span> 份
                  {packet.maxRealm
                    ? ` · ${redPacketRealmLabel(packet.maxRealm)}`
                    : null}
                </p>
              </div>
            </div>
            <div className="bg-ink/8 flex justify-between gap-2 px-4 py-2 text-sm">
              <span>灵石红包</span>
              <span>
                {readOnly
                  ? '查看红包'
                  : isOwn
                    ? '查看领取详情'
                    : claimed
                      ? '已领取 · 查看详情'
                      : packet.status === 'exhausted'
                        ? '已领完'
                        : packet.status === 'expired'
                          ? '已过期'
                          : packet.maxRealm
                            ? '查看红包'
                            : '点击领取'}
              </span>
            </div>
          </button>
        ) : recruit ? (
          <span>
            {recruit.text}{' '}
            {!readOnly && (
              <Link
                className="text-teal font-semibold underline"
                to={recruit.href}
              >
                {isOwn ? '查看招募' : '申请入队'}
              </Link>
            )}
          </span>
        ) : message.channel === 'system' &&
          (message.messageType === 'alchemy_contest_rumor' ||
            message.messageType === 'baixiao_rumor' ||
            message.messageType === 'invasion_rumor') &&
          'nodeId' in message.payload &&
          typeof message.payload.nodeId === 'string' ? (
          <span>
            {renderTextMessage(message)}{' '}
            <Link
              className="text-teal font-semibold underline"
              to={`/game/map-v2?nodeId=${encodeURIComponent(message.payload.nodeId)}`}
            >
              {message.messageType === 'invasion_rumor'
                ? '前往镇魔营地'
                : message.messageType === 'baixiao_rumor'
                  ? '前往百晓盛会'
                  : '前往丹塔'}
            </Link>
          </span>
        ) : hunt ? (
          <span>
            {renderTextMessage(message)}{' '}
            <Link
              className="text-teal font-semibold underline"
              to={huntMapHref(hunt)}
            >
              前往查看
            </Link>
          </span>
        ) : message.messageType === 'combat_v6_replay' &&
          'version' in message.payload &&
          message.payload.version === 1 &&
          'shareCode' in message.payload &&
          typeof message.payload.shareCode === 'string' &&
          'sides' in message.payload &&
          Array.isArray(message.payload.sides) &&
          Array.isArray(message.payload.sides[0]) &&
          Array.isArray(message.payload.sides[1]) ? (
          <Link
            className="border-ink/15 hover:border-teal dark:bg-paper-2 block border border-dashed bg-white/55 px-3 py-2"
            to={`/combat-replay/${message.payload.shareCode}`}
          >
            <span className="text-teal font-semibold">
              战斗回放 · {message.payload.sides[0].join('、')} 对阵{' '}
              {message.payload.sides[1].join('、')}
            </span>
            <span className="text-ink-secondary ml-2 text-xs">
              {message.payload.roundCount} 回合 · 点击查看
            </span>
            {message.payload.text ? (
              <p className="mt-1">{message.payload.text}</p>
            ) : null}
          </Link>
        ) : message.messageType === 'beast_showcase' ||
          message.messageType === 'item_showcase' ? (
          <ChatShowcaseMessage
            messageType={message.messageType}
            payload={message.payload}
            fallback={renderTextMessage(message)}
          />
        ) : (
          renderTextMessage(message)
        )}
      </ChatMessageFrame>
    </>
  );
});
