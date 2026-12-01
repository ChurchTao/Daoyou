import type { RealmType } from '@daoyou/constants/realms';
import {
  INVASION_CARDS,
  type InvasionCard,
  type InvasionCards,
  type InvasionMember,
  type InvasionPhase,
  type InvasionResources,
  type InvasionReward,
} from '@daoyou/game-domain/invasion';
import { z } from 'zod';
import type { WeeklyRankingPeriod } from './weekly-activity.js';

export const InvasionCommandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('recruit'), advertised: z.boolean() }),
  z.strictObject({ type: z.literal('start') }),
  z.strictObject({
    type: z.literal('next'),
    runId: z.uuid(),
    wave: z.number().int().positive(),
  }),
  z.strictObject({ type: z.literal('withdraw') }),
  z.strictObject({ type: z.literal('ready'), ready: z.boolean() }),
  z.strictObject({
    type: z.literal('card'),
    card: z.enum(INVASION_CARDS).nullable(),
  }),
  z.strictObject({
    type: z.literal('recover'),
    itemId: z.uuid(),
    revision: z.number().int().nonnegative().optional(),
    quantity: z.number().int().min(1).max(99).optional(),
    requestId: z.uuid(),
  }),
]);
export type InvasionCommand = z.infer<typeof InvasionCommandSchema>;
export type InvasionIdentity = Pick<
  InvasionMember,
  'cultivatorId' | 'name' | 'title' | 'gender' | 'realm' | 'realmStage'
> & { avatarId?: string | null };
export type InvasionPublicTeam = { id: string; members: InvasionIdentity[] };
export type InvasionPreviousWave = { wave: number } & (
  | { status: 'assist' | 'pending' | 'milestone' }
  | { status: 'settled'; reward: InvasionReward | null }
);
export type InvasionStatus = {
  week: string;
  opensAt: number;
  closesAt: number;
  serverNow: number;
  otherCharacter: boolean;
  completedWave: number;
  lastBattleId: string | null;
  reward: InvasionReward | null;
  rewardsPending: boolean;
  team:
    | (InvasionPublicTeam & {
        phase: InvasionPhase;
        realm: RealmType;
        leader: boolean;
        captainId: string;
        startBlockedReason?: string;
        regrouping?: boolean;
        recruiting?: boolean;
        ready: string[];
        wave: number;
        restEndsAt: number | null;
        battleId: string | null;
        firstClear: boolean;
        previousWave?: InvasionPreviousWave;
        resources: Record<string, InvasionResources>;
        self: { cards: InvasionCards; selected?: InvasionCard };
        /** 波间可服用的人物丹药和灵果，沿用已有接口字段名。 */
        recovery: { id: string; name: string; quantity: number }[];
      })
    | null;
};
export type InvasionRanking = {
  period: WeeklyRankingPeriod;
  rows: (InvasionPublicTeam & {
    realm: RealmType;
    rank: number;
    wave: number;
    participants: InvasionIdentity[];
  })[];
};
