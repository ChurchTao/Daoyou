import type { DirectPartyInvite } from '@daoyou/contracts/direct-messages';
import {
  PARTY_APPLICATION_TTL_MS,
  PARTY_CAPACITY,
} from '@daoyou/contracts/party';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import { parties } from '@server/lib/drizzle/schema.js';
import { eq } from 'drizzle-orm';
import {
  addPartyMember,
  lockPartyApplicant,
  partyForUser,
  partyOwns,
  readParty,
} from './party.service.js';

type PartyActor = Pick<ActiveCultivatorRef, 'userId' | 'cultivatorId'>;

async function invitedParty(
  tx: DbTransaction,
  partyId: string,
  captain: PartyActor,
) {
  const party = await readParty(partyId, tx, 'update');
  if (!party) throw new ConflictException('队伍已解散');
  if (party.leaderId !== captain.userId || !partyOwns(party, captain))
    throw new ForbiddenException('只有当前队长的邀请有效');
  if (party.members.length >= PARTY_CAPACITY)
    throw new ConflictException('队伍已满');
  return party;
}

export async function createPartyInvite(
  tx: DbTransaction,
  partyId: string,
  captain: PartyActor,
  recipientUserId: string,
): Promise<DirectPartyInvite> {
  await invitedParty(tx, partyId, captain);
  if (await partyForUser(recipientUserId, tx))
    throw new ConflictException('这位道友已有队伍');
  return {
    partyId,
    expiresAt: Date.now() + PARTY_APPLICATION_TTL_MS,
    accepted: false,
  };
}

export async function joinInvitedParty(
  tx: DbTransaction,
  invite: DirectPartyInvite,
  captain: PartyActor,
  recipient: PartyActor,
) {
  await lockPartyApplicant(tx, recipient.userId);
  const party = await invitedParty(tx, invite.partyId, captain);
  if (invite.expiresAt <= Date.now())
    throw new ConflictException('组队邀请已过期');
  await addPartyMember(tx, party.id, recipient);
  await tx
    .update(parties)
    .set({ revision: party.revision + 1 })
    .where(eq(parties.id, party.id));
  return [...party.members.map((member) => member.userId), recipient.userId];
}
