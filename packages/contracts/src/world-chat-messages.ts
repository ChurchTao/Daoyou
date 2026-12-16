import type { BeastTradePreview } from '@daoyou/game-domain/beasts';
import type { InventoryShowcasePayload } from '@daoyou/game-domain/items/catalog';
import type { CultivatorPortraitRef } from './cultivatorAvatar.js';

export type WorldChatMessageChannel = 'system' | 'world' | 'sect';

export type WorldChatChannel = WorldChatMessageChannel;

export const WORLD_CHAT_MESSAGE_TYPES = [
  'world_clear',
  'system_notice',
  'hunt_rumor',
  'alchemy_contest_rumor',
  'baixiao_rumor',
  'invasion_rumor',
  'text',
  'item_showcase',
  'beast_showcase',
  'combat_v6_replay',
  'hunt_recruit',
  'party_recruit',
  'red_packet',
] as const;
export type WorldChatMessageType = (typeof WORLD_CHAT_MESSAGE_TYPES)[number];

export interface WorldChatCombatV6ReplayPayload {
  version: 1;
  shareCode: string;
  sides: [string[], string[]];
  roundCount: number;
  text?: string;
}

export interface WorldChatTextPayload {
  text: string;
}

export type WorldChatItemShowcasePayload = InventoryShowcasePayload;

export interface WorldChatBeastShowcasePayload {
  version: 1;
  beast: BeastTradePreview;
  text?: string;
}

export interface WorldChatHuntRecruitPayload {
  version: 1;
  teamId: string;
  text: string;
  minRealm: string;
  maxRealm: string;
  memberCount: number;
  eventId?: string;
  targetLabel?: string;
}

export interface RedPacketSummary {
  id: string;
  amount: number;
  count: number;
  remainingCount: number;
  mode: 'random' | 'equal';
  greeting: string;
  maxRealm?: string;
  expiresAt: string;
  status: 'open' | 'exhausted' | 'expired';
  revision: number;
  refundStatus: 'none' | 'pending' | 'refunded';
  refundAmount: number;
}

export type RedPacketMode = RedPacketSummary['mode'];
export type RedPacketCreateInput = {
  amount: number;
  count: number;
  mode: RedPacketMode;
  maxRealm?: string;
  greeting: string;
  clientMessageId: string;
};

export interface RedPacketClaimDTO {
  amount: number;
  claimedAt: string;
}

export interface RedPacketDetails {
  packet: RedPacketSummary;
  isSender: boolean;
  exceedsRealmLimit: boolean;
  myClaim: RedPacketClaimDTO | null;
  claims: (RedPacketClaimDTO & { senderName: string })[];
}

export type RedPacketDetail = RedPacketDetails;
export type RedPacketClaim = RedPacketClaimDTO;

export interface WorldChatReply {
  messageId: string;
  sequence?: number;
  senderName: string;
  messageType: WorldChatMessageType;
  summary: string;
  availability: 'available' | 'expired' | 'hidden';
}

export interface WorldChatPagination {
  beforeCursor: string | null;
  afterCursor: string | null;
  hasMore: boolean;
  worldClearSequence?: number;
  hasMoreBefore?: boolean;
  hasMoreAfter?: boolean;
}

export interface WorldChatPayloadMap {
  world_clear: WorldChatTextPayload;
  system_notice: WorldChatTextPayload;
  invasion_rumor: { text: string; week: string; nodeId: string };
  baixiao_rumor: { text: string; week: string; nodeId: string };
  alchemy_contest_rumor: { text: string; week: string; nodeId: string };
  hunt_rumor: { text: string; eventId: string; nodeId: string };
  text: WorldChatTextPayload;
  item_showcase: WorldChatItemShowcasePayload;
  beast_showcase: WorldChatBeastShowcasePayload;
  combat_v6_replay: WorldChatCombatV6ReplayPayload;
  hunt_recruit: WorldChatHuntRecruitPayload;
  party_recruit: {
    version: 1;
    partyId: string;
    recruitmentId: string;
    text: string;
  };
  red_packet: { version: 1; packet: RedPacketSummary };
}

export type ChatShowcase =
  | { messageType: 'item_showcase'; payload: WorldChatItemShowcasePayload }
  | { messageType: 'beast_showcase'; payload: WorldChatBeastShowcasePayload };

export type WorldChatPayload = WorldChatPayloadMap[WorldChatMessageType];

export interface WorldChatMessageDTO {
  id: string;
  sequence: number;
  clientMessageId: string | null;
  reply: WorldChatReply | null;
  channel: WorldChatMessageChannel;
  sectId: string | null;
  senderUserId: string;
  senderCultivatorId: string | null;
  senderName: string;
  senderRealm: string;
  senderRealmStage: string;
  senderTitle?: string | null;
  senderPortrait?: CultivatorPortraitRef;
  messageType: WorldChatMessageType;
  textContent: string | null;
  payload: WorldChatPayload;
  status: 'active' | 'hidden' | 'deleted';
  createdAt: string;
}
