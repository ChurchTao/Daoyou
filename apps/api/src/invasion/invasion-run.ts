import type { InvasionCard } from '@daoyou/game-domain/invasion';
import { ConflictException } from '@nestjs/common';
import {
  db,
  type DbExecutor,
  type DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  invasionProgress,
  invasionRuns,
  invasionWeeks,
} from '@server/lib/drizzle/schema.js';
import { readParty } from '@server/parties/party.service.js';
import { and, asc, eq } from 'drizzle-orm';

export type InvasionRun = typeof invasionRuns.$inferSelect;
export type InvasionProgress = typeof invasionProgress.$inferSelect;

export async function invasionClosesAt(
  week: string,
  executor: DbExecutor = db,
) {
  const [period] = await executor
    .select({ closesAt: invasionWeeks.closesAt })
    .from(invasionWeeks)
    .where(eq(invasionWeeks.week, week));
  if (!period) throw new Error(`Missing invasion period ${week}`);
  return period.closesAt.getTime();
}

export const progressKey = (week: string, userId: string) =>
  and(eq(invasionProgress.week, week), eq(invasionProgress.userId, userId));

export function runProgress(runId: string, executor: DbExecutor = db) {
  return executor
    .select()
    .from(invasionProgress)
    .where(eq(invasionProgress.activeRunId, runId))
    .orderBy(asc(invasionProgress.userId));
}

export function invasionHand(
  hand: InvasionProgress['cards'] = {},
  legacy?: InvasionCard,
) {
  const { selected = legacy, ...cards } = hand;
  return {
    cards,
    selected: selected && cards[selected] ? selected : undefined,
  };
}

export function waveSelections(members: InvasionProgress[]) {
  const snapshot: InvasionRun['selectedCards'] = {};
  for (const member of members) {
    const { selected } = invasionHand(member.cards);
    if (selected) snapshot[member.cultivatorId] = selected;
  }
  return snapshot;
}

// Older active runs kept an unspent choice on the run only. Adopt it under
// the run and progress locks before the first rest edit, launch or withdrawal.
export async function adoptRunSelections(
  tx: DbTransaction,
  run: InvasionRun,
  members: InvasionProgress[],
) {
  for (const member of members) {
    const card = run.selectedCards[member.cultivatorId];
    if (!card || member.cards.selected || !member.cards[card]) continue;
    member.cards = { ...member.cards, selected: card };
    await tx
      .update(invasionProgress)
      .set({ cards: member.cards })
      .where(progressKey(member.week, member.userId));
  }
}

export async function lockRestHands(tx: DbTransaction, run: InvasionRun) {
  const members = await runProgress(run.id, tx).for('update');
  if (run.phase === 'rest' && Object.keys(run.selectedCards).length) {
    await adoptRunSelections(tx, run, members);
    await tx
      .update(invasionRuns)
      .set({ selectedCards: {} })
      .where(eq(invasionRuns.id, run.id));
  }
  return members;
}

export async function invasionRosterMatches(
  run: InvasionRun,
  executor: DbExecutor = db,
) {
  const party = await readParty(run.partyId, executor);
  return party?.revision === run.partyRevision;
}

/** Serialize personal food use with the next wave taking its entry snapshot. */
export async function lockInvasionFoodWindow(
  cultivatorId: string,
  tx: DbTransaction,
) {
  const [entry] = await tx
    .select({ run: invasionRuns })
    .from(invasionRuns)
    .innerJoin(
      invasionProgress,
      eq(invasionProgress.activeRunId, invasionRuns.id),
    )
    .where(eq(invasionProgress.cultivatorId, cultivatorId))
    .for('update', { of: invasionRuns });
  if (!entry) return null;
  const { run } = entry;
  if (
    run.phase !== 'rest' ||
    !run.dueAt ||
    !(await invasionRosterMatches(run, tx))
  ) {
    throw new Error('当前不在波间休憩，暂不可服药');
  }
  const deadline = Math.min(run.dueAt, await invasionClosesAt(run.week, tx));
  if (Date.now() >= deadline) throw new Error('休憩已结束');
  return deadline;
}

// Callers hold the run row lock before releasing its occupied accounts.
export async function finishInvasionRun(tx: DbTransaction, runId: string) {
  await tx
    .update(invasionRuns)
    .set({
      phase: 'finished',
      dueAt: null,
      battleId: null,
      ready: [],
      selectedCards: {},
    })
    .where(eq(invasionRuns.id, runId));
  await tx
    .update(invasionProgress)
    .set({ activeRunId: null })
    .where(eq(invasionProgress.activeRunId, runId));
}

export async function consumeInvasionCards(
  tx: DbTransaction,
  run: InvasionRun,
  progress: InvasionProgress[],
) {
  for (const member of progress) {
    const card = run.selectedCards[member.cultivatorId];
    if (!card) continue;
    const count = member.cards[card] ?? 0;
    if (count < 1) throw new ConflictException('手中没有这张增益卡');
    member.cards = { ...invasionHand(member.cards).cards, [card]: count - 1 };
    await tx
      .update(invasionProgress)
      .set({ cards: member.cards })
      .where(progressKey(member.week, member.userId));
  }
}
