import { INVASION_ENEMY_REVISION } from '@daoyou/game-content/invasion';
import type { InvasionRanking } from '@daoyou/contracts/invasion';
import {
  INVASION_NODE_ID,
  type InvasionMember,
} from '@daoyou/game-domain/invasion';
import { invasionWeek } from '@daoyou/game-rules/invasion';
import {
  MAX_WEEKLY_REPUTATION_RANK,
  weeklyReputationForRank,
} from '@daoyou/game-rules/rankings/ranking';
import { rewardAttachments } from '@daoyou/game-rules/rewards/materials';
import { db, type DbExecutor } from '@server/lib/drizzle/db.js';
import {
  cultivators,
  invasionProgress,
  invasionRuns,
  invasionWeeks,
} from '@server/lib/drizzle/schema.js';
import { publishTransactionalMessageBestEffort } from '@server/lib/mq/transactionalMessagePublisher.js';
import { MailService } from '@server/mail/application/MailService.js';
import { createAndPublishWorldChatMessage } from '@server/social/application/chatDelivery.js';
import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';

export function invasionIdentity(member: InvasionMember) {
  const { cultivatorId, name, title, gender, realm, realmStage } = member;
  return { cultivatorId, name, title, gender, realm, realmStage };
}

export async function prepareInvasionWeek(
  clock: ReturnType<typeof invasionWeek>,
) {
  const columns = { announcedAt: invasionWeeks.announcedAt };
  const [existing] = await db
    .select(columns)
    .from(invasionWeeks)
    .where(eq(invasionWeeks.week, clock.week));
  if (existing) return existing;
  const [prepared] = await db
    .insert(invasionWeeks)
    .values({
      week: clock.week,
      closesAt: new Date(clock.closesAt),
      materials: [],
      enemyContentRevision: INVASION_ENEMY_REVISION,
    })
    .onConflictDoNothing()
    .returning(columns);
  if (prepared) return prepared;
  const [week] = await db
    .select(columns)
    .from(invasionWeeks)
    .where(eq(invasionWeeks.week, clock.week));
  return week;
}

export async function invasionEnemyRevision(week: string) {
  const columns = { revision: invasionWeeks.enemyContentRevision };
  const read = async () => {
    const [period] = await db.select(columns).from(invasionWeeks).where(eq(invasionWeeks.week, week));
    return period?.revision;
  };
  const existing = await read();
  if (existing) return existing;
  const [pinned] = await db
    .update(invasionWeeks)
    .set({ enemyContentRevision: INVASION_ENEMY_REVISION })
    .where(and(eq(invasionWeeks.week, week), isNull(invasionWeeks.enemyContentRevision)))
    .returning(columns);
  const revision = pinned?.revision ?? await read();
  if (!revision) throw new Error(`Missing invasion enemy revision for ${week}`);
  return revision;
}

export async function announceInvasion(clock: ReturnType<typeof invasionWeek>) {
  const week = await prepareInvasionWeek(clock);
  if (!week) return false;
  if (week.announcedAt) return true;
  const hash = createHash('sha256')
    .update(`invasion:${clock.week}`)
    .digest('hex');
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const text =
    '天南镇魔营地传来警讯，古魔正在冲击界隙。各境道友可在本期结伴驰援。';
  await createAndPublishWorldChatMessage({
    id,
    createdAt: new Date().toISOString(),
    channel: 'system',
    senderUserId: 'system',
    senderCultivatorId: null,
    senderName: '修仙界传闻',
    senderRealm: '',
    senderRealmStage: '',
    messageType: 'invasion_rumor',
    textContent: text,
    payload: { text, week: clock.week, nodeId: INVASION_NODE_ID },
  });
  await db
    .update(invasionWeeks)
    .set({ announcedAt: new Date() })
    .where(eq(invasionWeeks.week, clock.week));
  return true;
}

export async function publishInvasionWeeks(now: number) {
  const weeks = await db
    .select({ week: invasionWeeks.week })
    .from(invasionWeeks)
    .where(
      and(
        isNull(invasionWeeks.publishedAt),
        lte(invasionWeeks.closesAt, new Date(now)),
      ),
    )
    .orderBy(invasionWeeks.closesAt)
    .limit(10);
  for (const { week } of weeks) {
    const mails = await db.transaction(async (tx) => {
      const [round] = await tx
        .select()
        .from(invasionWeeks)
        .where(eq(invasionWeeks.week, week))
        .for('update');
      if (!round || round.publishedAt) return [];
      const [running] = await tx
        .select({ id: invasionRuns.id })
        .from(invasionRuns)
        .where(
          and(
            eq(invasionRuns.week, week),
            inArray(invasionRuns.phase, ['launching', 'battle', 'rest']),
          ),
        )
        .limit(1);
      if (running) return [];

      const rows = await invasionRankingRows(tx, week);
      const sent = [];
      for (const { rank, realm, recipientId } of rows) {
        if (!recipientId) continue;
        const quantity = weeklyReputationForRank(rank);
        sent.push(
          await MailService.sendNewRewardMail(
            recipientId,
            '古魔入侵排名奖励',
            `本期古魔入侵已封榜。道友在${realm}除魔榜位列第 ${rank} 名，请收下声望 ${quantity}。`,
            rewardAttachments([{ type: 'reputation', quantity }]),
            'reward',
            tx,
          ),
        );
      }
      await tx
        .update(invasionWeeks)
        .set({ publishedAt: new Date() })
        .where(eq(invasionWeeks.week, week));
      return sent;
    });
    for (const mail of mails) {
      publishTransactionalMessageBestEffort(mail.domainEventId, {
        source: 'invasion-ranking-reward',
        mailId: mail.id,
      });
    }
  }
}

function invasionRankingRows(executor: DbExecutor, week: string) {
  const scores = executor.$with('invasion_scores').as(
    executor
      .select({
        runId: invasionRuns.id,
        realm: invasionRuns.realm,
        wave: invasionProgress.completedWave,
      })
      .from(invasionProgress)
      .innerJoin(invasionRuns, eq(invasionRuns.id, invasionProgress.lastRunId))
      .where(eq(invasionProgress.week, week))
      .groupBy(invasionRuns.id, invasionProgress.completedWave),
  );
  const ranked = executor.$with('invasion_ranked').as(
    executor
      .select({
        runId: scores.runId,
        realm: scores.realm,
        wave: scores.wave,
        rank: sql<number>`rank() over (partition by ${scores.realm} order by ${scores.wave} desc)`
          .mapWith(Number)
          .as('rank'),
      })
      .from(scores),
  );
  return executor
    .with(scores, ranked)
    .select({
      runId: ranked.runId,
      realm: ranked.realm,
      wave: ranked.wave,
      rank: ranked.rank,
      memberId: invasionProgress.cultivatorId,
      participants: invasionRuns.members,
      recipientId: cultivators.id,
    })
    .from(ranked)
    .innerJoin(invasionRuns, eq(invasionRuns.id, ranked.runId))
    .innerJoin(
      invasionProgress,
      and(
        eq(invasionProgress.week, week),
        eq(invasionProgress.lastRunId, ranked.runId),
        eq(invasionProgress.completedWave, ranked.wave),
      ),
    )
    .leftJoin(
      cultivators,
      and(
        eq(cultivators.id, invasionProgress.cultivatorId),
        eq(cultivators.userId, invasionProgress.userId),
      ),
    )
    .where(lte(ranked.rank, MAX_WEEKLY_REPUTATION_RANK))
    .orderBy(ranked.rank, ranked.runId, invasionProgress.userId);
}

export async function readInvasionRanking(
  previous = false,
): Promise<InvasionRanking> {
  const now = Date.now();
  const clock = invasionWeek(now, previous ? -1 : 0);
  const [round] = await db
    .select()
    .from(invasionWeeks)
    .where(eq(invasionWeeks.week, clock.week));
  const closesAt = round?.closesAt.getTime() ?? clock.closesAt;
  const period: InvasionRanking['period'] = {
    week: clock.week,
    closesAt,
    state: round?.publishedAt
      ? 'settled'
      : !previous
        ? 'live'
        : round
          ? 'closing'
          : 'unavailable',
  };
  if (!round) return { period, rows: [] };

  const rows = await invasionRankingRows(db, round.week);
  const groups = new Map<string, InvasionRanking['rows'][number]>();
  for (const row of rows) {
    const id = `${row.runId}:${row.wave}`;
    const group: InvasionRanking['rows'][number] = groups.get(id) ?? {
      id,
      wave: row.wave,
      realm: row.realm,
      rank: row.rank,
      participants: row.participants.map(invasionIdentity),
      members: [],
    };
    const member = group.participants.find(
      ({ cultivatorId }) => cultivatorId === row.memberId,
    );
    if (member) group.members.push(member);
    groups.set(id, group);
  }
  const teams = [...groups.values()];
  const ids = [...new Set(teams.flatMap((team) => team.participants.map((member) => member.cultivatorId)))];
  if (ids.length) {
    const portraits = await db.select({ id: cultivators.id, avatarId: cultivators.avatarId })
      .from(cultivators)
      .where(and(inArray(cultivators.id, ids), eq(cultivators.status, 'active')));
    const avatarById = new Map(portraits.map(({ id, avatarId }) => [id, avatarId]));
    // The credited roster shares these participant objects.
    for (const team of teams) {
      for (const member of team.participants)
        member.avatarId = avatarById.get(member.cultivatorId) ?? null;
    }
  }
  return { period, rows: teams };
}
