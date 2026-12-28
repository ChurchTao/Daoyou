import type { ArenaRoomStatusV1, ArenaRoomV1 } from './arena.js';
import type { PartyChatMessage } from './party.js';
import type { ResourceChange, ResourceScope } from './resources/index.js';
import type {
  RedPacketSummary,
  WorldChatMessageDTO,
} from './world-chat-messages.js';

export const REALTIME_CHANNELS = [
  'world-chat',
  'player-state',
  'arena-room',
  'social',
] as const;

export const REALTIME_LIMIT_MESSAGES = {
  REALTIME_ACCOUNT_FULL: '此账号的实时连接已满。',
  REALTIME_IP_FULL: '当前网络的实时连接过多，请稍后重试。',
} as const;

export type RealtimeLimitCode = keyof typeof REALTIME_LIMIT_MESSAGES;
export const REALTIME_REPLACED_REASON = 'connection replaced';

export type RealtimeChannel = (typeof REALTIME_CHANNELS)[number];

export type RealtimePlayerStatePayload = {
  changes: ResourceChange[];
};

export type SocialChangedPayload = {
  cultivatorId: string | null;
  kind: 'visibility' | 'friends' | 'direct-chat' | 'mentorship' | 'achievements' | 'trade';
  tradeId?: string;
  beastsChanged?: boolean;
  conversationId?: string;
  sequence?: number;
};

export type ArenaRoomChangedPayloadV1 = {
  roomId: string;
  revision: number;
  status: ArenaRoomStatusV1;
  /** Full Redis-authoritative room snapshot when the room still exists. */
  room?: ArenaRoomV1;
};

export type RealtimeServerEvent =
  | { type: 'play-verification.clock'; payload: { round: number; remainingMs: number } }
  | { type: 'social.changed'; payload: SocialChangedPayload }
  | {
      type: 'ready';
      payload: {
        cultivatorId: string | null;
        channels: RealtimeChannel[];
        resourceScopes: ResourceScope[];
      };
    }
  | {
      type: 'world-chat.message';
      payload: WorldChatMessageDTO;
    }
  | {
      type: 'world-chat.red-packet';
      payload: {
        channel: 'world' | 'sect';
        sectId: string | null;
        packet: RedPacketSummary;
      };
    }
  | {
      type: 'player-state.events';
      payload: RealtimePlayerStatePayload;
    }
  | {
      type: 'arena-room.changed';
      payload: ArenaRoomChangedPayloadV1;
    }
  | {
      type: 'hunt-team.chat';
      payload: PartyChatMessage;
    }
  | {
      type: 'hunt-team.started';
      payload: { teamId: string };
    }
  | { type: 'party.changed'; payload: null }
  | { type: 'party.vitals.changed'; payload: { partyId: string } }
  | { type: 'party.presence.changed'; payload: { partyId: string } }
  | {
      type: 'ping';
      payload: {
        serverTime: string;
      };
    };

export type RealtimeServerEventType = RealtimeServerEvent['type'];

export type RealtimeClientEvent = {
  type: 'pong';
};
