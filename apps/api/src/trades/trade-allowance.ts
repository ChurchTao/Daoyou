import { DAILY_TRADE_LIMIT } from '@daoyou/contracts/trades';
import { remainingActiveTrades, tradeDay } from '@daoyou/game-rules/inventory';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { consumeBagConsumable } from '@server/inventory/application/BagConsumables.js';
import type { DbExecutor, DbTransaction } from '@server/lib/drizzle/db.js';
import { friendTrades as trades } from '@server/lib/drizzle/schema.js';
import { redis } from '@server/lib/redis/index.js';
import { and, count, eq, gte, lt, sql } from 'drizzle-orm';

function unavailable(): never {
  throw new ServiceUnavailableException({
    error: '暂时无法更新主动交易次数，请稍后重试',
  });
}

async function allowance(q: DbExecutor, owner: string, at: Date) {
  const { day, start, end } = tradeDay(at);
  const key = `trade:daily:reset:${owner}:${day}`;
  const cached = await redis.get(key).catch(unavailable);
  // Redis may outlive a rolled-back inventory transaction. Only honor a
  // baseline whose PostgreSQL transaction actually committed.
  const reset = cached?.match(/^(\d+):(\d+)$/);
  const [row] = await q
    .select({
      completed: count(),
      committed: reset
        ? sql<boolean>`pg_xact_status(${reset[2]}::xid8) = 'committed'`
        : sql<boolean>`false`,
    })
    .from(trades)
    .where(
      and(
        eq(trades.status, 'completed'),
        eq(trades.senderId, owner),
        gte(trades.completedAt, start),
        lt(trades.completedAt, end),
      ),
    );
  const baseline = reset && row.committed ? Number(reset[1]) : 0;
  const remaining = remainingActiveTrades(
    row.completed,
    baseline,
    DAILY_TRADE_LIMIT,
  );
  return { key, end, completed: row.completed, remaining };
}

export async function dailyRemaining(q: DbExecutor, owner: string, at: Date) {
  return (await allowance(q, owner, at)).remaining;
}

export async function checkDailyLimit(
  tx: DbTransaction,
  sender: string,
  at: Date,
) {
  if (!(await dailyRemaining(tx, sender, at)))
    throw new ConflictException(
      '发起方今日主动交易次数已用尽，可使用通商符或等到北京时间零点',
    );
}

// Both bag use and quick invitations hold the same player mutation lock as settlement.
export async function resetActiveTrades(
  tx: DbTransaction,
  owner: string,
  itemId: string,
) {
  const { remaining, completed, key, end } = await allowance(
    tx,
    owner,
    new Date(),
  );
  if (remaining)
    throw new ConflictException({
      error: `今日还有 ${remaining} 次主动交易机会，用尽后方可使用通商符`,
    });
  await consumeBagConsumable(owner, itemId, 1, tx);
  const {
    rows: [row],
  } = await tx.execute<{ xid: string }>(
    sql`select pg_current_xact_id()::text as xid`,
  );
  await redis
    .set(key, `${completed}:${row.xid}`, 'PXAT', end.getTime())
    .catch(unavailable);
  if (Date.now() >= end.getTime())
    throw new ConflictException({ error: '今日次数已刷新，请重试' });
  return `已使用通商符，恢复 ${DAILY_TRADE_LIMIT} 次主动交易机会`;
}
