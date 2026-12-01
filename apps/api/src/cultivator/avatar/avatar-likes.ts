import type {
  AvatarLikeState,
  SetAvatarLikeInput,
} from '@daoyou/contracts/player/avatar';
import type { PortraitRanking } from '@daoyou/contracts/rankings';
import { authUsers } from '@server/lib/auth/schema.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type {
  DbClient,
  DbExecutor,
  DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  cultivatorAvatars as avatars,
  cultivators,
  cultivatorAvatarLikes as likes,
} from '@server/lib/drizzle/schema.js';
import {
  assertSocialAccountsAvailable,
  lockSocialAccounts,
  socialError,
} from '@server/social/application/SocialTransaction.js';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';

export async function readAvatarLikes(
  tx: DbExecutor,
  avatarId: string,
  ownerId: string,
  viewerId: string,
  lockForEquip = false,
): Promise<AvatarLikeState | undefined> {
  const query = tx
    .select({
      likeCount: avatars.likeCount,
      vote: likes.avatarId,
    })
    .from(avatars)
    .leftJoin(
      likes,
      and(eq(likes.avatarId, avatars.id), eq(likes.voterUserId, viewerId)),
    )
    .where(
      and(
        eq(avatars.id, avatarId),
        eq(avatars.userId, ownerId),
        eq(avatars.status, 'ready'),
        isNull(avatars.deletedAt),
      ),
    );
  const [row] = await (lockForEquip
    ? query.for('no key update', { of: avatars })
    : query);
  if (row)
    return {
      likeCount: row.likeCount,
      likedByMe: !!row.vote,
    };
}

export function setAvatarLike(
  db: DbClient,
  actor: ActiveCultivatorRef,
  targetId: string,
  { avatarId, liked, source }: SetAvatarLikeInput,
): Promise<AvatarLikeState> {
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: cultivators.userId })
      .from(cultivators)
      .where(eq(cultivators.id, targetId));
    if (!owner) return socialError('这幅墨像暂不可用', 404);
    await lockSocialAccounts(tx, [actor.userId, owner.id]);
    await assertSocialAccountsAvailable(tx, [actor.userId, owner.id]);
    const [target] = await tx
      .select({ avatarId: cultivators.avatarId })
      .from(cultivators)
      .where(
        and(
          eq(cultivators.id, targetId),
          eq(cultivators.userId, owner.id),
          eq(cultivators.status, 'active'),
        ),
      );
    const [voter] = await tx
      .select({ id: cultivators.id })
      .from(cultivators)
      .where(
        and(
          eq(cultivators.id, actor.cultivatorId),
          eq(cultivators.userId, actor.userId),
          eq(cultivators.status, 'active'),
        ),
      );
    if (!target || !voter)
      return socialError('角色状态已变化，请刷新后重试', 409);
    if (source === 'card' && target.avatarId !== avatarId)
      return socialError('道友已更换头像，请确认后再点赞', 409);

    const [work] = await tx
      .select({ likeCount: avatars.likeCount })
      .from(avatars)
      .where(
        and(
          eq(avatars.id, avatarId),
          eq(avatars.userId, owner.id),
          eq(avatars.status, 'ready'),
          isNull(avatars.deletedAt),
        ),
      )
      .for('no key update');
    if (
      !work ||
      (source === 'ranking' &&
        liked &&
        work.likeCount === 0 &&
        target.avatarId !== avatarId)
    )
      return socialError('这幅墨像已不在榜上，请刷新后重试', 409);

    const changed = liked
      ? await tx
          .insert(likes)
          .values({ avatarId, voterUserId: actor.userId })
          .onConflictDoNothing()
          .returning({ avatarId: likes.avatarId })
      : await tx
          .delete(likes)
          .where(
            and(
              eq(likes.avatarId, avatarId),
              eq(likes.voterUserId, actor.userId),
            ),
          )
          .returning({ avatarId: likes.avatarId });
    const likeCount = work.likeCount + (changed.length ? (liked ? 1 : -1) : 0);
    if (changed.length)
      await tx
        .update(avatars)
        .set({ likeCount })
        .where(eq(avatars.id, avatarId));
    return { likeCount, likedByMe: liked };
  });
}

export function readPortraitRanking(
  db: DbClient,
  actor: ActiveCultivatorRef,
): Promise<PortraitRanking> {
  return db.transaction(
    async (tx) => {
      const owner = tx
        .select({
          id: cultivators.id,
          name: cultivators.name,
          gender: cultivators.gender,
        })
        .from(cultivators)
        .where(
          and(
            eq(cultivators.userId, avatars.userId),
            eq(cultivators.status, 'active'),
          ),
        )
        .orderBy(desc(cultivators.updatedAt), asc(cultivators.id))
        .limit(1)
        .as('portrait_owner');
      const leaders = tx.$with('portrait_leaders').as(
        tx
          .select({
            avatarId: avatars.id,
            ownerId: avatars.userId,
            likeCount: avatars.likeCount,
            createdAt: avatars.createdAt,
            cultivatorId: sql<string>`${owner.id}`.as('cultivator_id'),
            name: owner.name,
            gender: owner.gender,
          })
          .from(avatars)
          .innerJoinLateral(owner, sql`true`)
          .innerJoin(authUsers, eq(authUsers.id, avatars.userId))
          .where(
            sql`${avatars.status} = 'ready' and ${avatars.deletedAt} is null and ${avatars.likeCount} > 0`,
          )
          .orderBy(
            sql`${avatars.likeCount} desc nulls last`,
            asc(avatars.createdAt),
            asc(avatars.id),
          )
          .limit(100),
      );
      const rows = await tx
        .with(leaders)
        .select({
          avatarId: leaders.avatarId,
          cultivatorId: leaders.cultivatorId,
          ownerId: leaders.ownerId,
          name: leaders.name,
          gender: leaders.gender,
          likeCount: leaders.likeCount,
          vote: likes.avatarId,
        })
        .from(leaders)
        .leftJoin(
          likes,
          and(
            eq(likes.avatarId, leaders.avatarId),
            eq(likes.voterUserId, actor.userId),
          ),
        )
        .orderBy(
          desc(leaders.likeCount),
          asc(leaders.createdAt),
          asc(leaders.avatarId),
        );

      const entries = rows.map((row, index) => ({
        avatarId: row.avatarId,
        cultivatorId: row.cultivatorId,
        name: row.name,
        gender: row.gender,
        likeCount: row.likeCount,
        rank: index + 1,
        likedByMe: !!row.vote,
      }));
      const ownEntries = entries.filter(
        (_, index) => rows[index].ownerId === actor.userId,
      );
      const [active] = await tx
        .select({ avatarId: avatars.id, likeCount: avatars.likeCount })
        .from(cultivators)
        .innerJoin(
          avatars,
          and(
            eq(avatars.id, cultivators.avatarId),
            eq(avatars.userId, actor.userId),
            eq(avatars.status, 'ready'),
            isNull(avatars.deletedAt),
          ),
        )
        .where(
          and(
            eq(cultivators.id, actor.cultivatorId),
            eq(cultivators.userId, actor.userId),
            eq(cultivators.status, 'active'),
          ),
        );
      const collection =
        active ||
        (
          await tx
            .select({ id: avatars.id })
            .from(avatars)
            .where(
              and(
                eq(avatars.userId, actor.userId),
                eq(avatars.status, 'ready'),
                isNull(avatars.deletedAt),
              ),
            )
            .limit(1)
        )[0];
      return {
        entries,
        mine: {
          hasCollection: !!collection,
          rankedWorks: ownEntries.length,
          bestRank: ownEntries[0]?.rank ?? null,
          active: active
            ? {
                ...active,
                rank:
                  ownEntries.find((entry) => entry.avatarId === active.avatarId)
                    ?.rank ?? null,
              }
            : null,
        },
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

/** Called with the erased account already locked by social maintenance. */
export async function eraseAccountAvatarLikes(
  tx: DbTransaction,
  userId: string,
) {
  const voted = tx
    .select({ id: likes.avatarId })
    .from(likes)
    .where(eq(likes.voterUserId, userId));
  const affected = await tx
    .select({ id: avatars.id })
    .from(avatars)
    .where(
      or(
        and(eq(avatars.userId, userId), sql`${avatars.likeCount} > 0`),
        inArray(avatars.id, voted),
      ),
    )
    .orderBy(avatars.id)
    .for('no key update');
  if (!affected.length) return;
  const owned = tx
    .select({ id: avatars.id })
    .from(avatars)
    .where(eq(avatars.userId, userId));
  await tx
    .delete(likes)
    .where(or(eq(likes.voterUserId, userId), inArray(likes.avatarId, owned)));
  await tx
    .update(avatars)
    .set({
      likeCount: sql`(select count(*)::integer from ${likes} where ${likes.avatarId} = ${avatars.id})`,
    })
    .where(
      inArray(
        avatars.id,
        affected.map(({ id }) => id),
      ),
    );
}
