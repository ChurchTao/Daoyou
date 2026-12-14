import type { ResourceChangeDescriptor } from '@daoyou/contracts/resources';
import type {
  CurrentTrades,
  TradeAction,
  TradeDetails,
  TradeEdit,
  TradeSide,
  TradeView,
} from '@daoyou/contracts/trades';
import { TRADE_RESET_TALISMAN_SCENARIO } from '@daoyou/game-content/social/config';
import { InventoryRuleError } from '@daoyou/game-domain/inventory';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { consumeBagItemInTransaction } from '@server/cultivator/application/CultivatorConditionApplicationService.js';
import { publicCultivatorPortrait } from '@server/cultivator/facts.js';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import { findBagTalisman } from '@server/inventory/application/BagConsumables.js';
import { InventoryError } from '@server/inventory/operations.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type {
  DbClient,
  DbExecutor,
  DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  cultivators,
  friendTradeSeats as seats,
  friendTrades as trades,
} from '@server/lib/drizzle/schema.js';
import { publishTransactionalMessageBestEffort } from '@server/lib/mq/transactionalMessagePublisher.js';
import {
  redisLockKeys,
  withRedisLock,
  type RedisLeaseContext,
} from '@server/lib/redis/lock.js';
import {
  findPlayerMutationRequest,
  insertPlayerMutationRequest,
} from '@server/lib/repositories/playerStateRepository.js';
import { createTransactionalMessage } from '@server/lib/repositories/transactionalMessageRepository.js';
import { resourceEventCommitter } from '@server/player/application/state/ResourceEventCommitter.js';
import { PresenceService } from '@server/presence/presence.service.js';
import { publishResourceEvents } from '@server/realtime/infrastructure/playerStateBroadcaster.js';
import { areFriends } from '@server/social/application/FriendService.js';
import {
  assertSocialContactAllowed,
  lockSocialAccounts,
} from '@server/social/application/SocialTransaction.js';
import { socialNotificationSubject } from '@server/social/social-notifications.js';
import {
  and,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  or,
} from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { checkDailyLimit, dailyRemaining } from './trade-allowance.js';
import {
  assertTradeOfferLimits,
  previewOffer,
  settleTrade,
} from './trade-assets.js';
import { expireFriendTrades } from './trade-lifecycle.js';

type Row = typeof trades.$inferSelect;
const inviteMs = 90_000;
const editingMs = 10 * 60_000;
const active = (row: Row) => row.status === 'invited' || row.status === 'open';
function liveTradesFor(owner: string) {
  return and(
    or(eq(trades.senderId, owner), eq(trades.recipientId, owner)),
    inArray(trades.status, ['invited', 'open']),
    gt(trades.expiresAt, new Date()),
  );
}
function view(row: Row): TradeView {
  return {
    id: row.id,
    revision: row.revision,
    offerRevision: row.offerRevision,
    notice: row.notice,
    status:
      active(row) && row.expiresAt.getTime() <= Date.now()
        ? 'expired'
        : row.status,
    sender: row.sender,
    recipient: row.recipient,
    expiresAt: row.expiresAt.toISOString(),
  };
}
function side(id: string, name: string): TradeSide {
  return {
    id,
    name,
    locked: false,
    confirmed: false,
    items: [],
    beasts: [],
    offer: { stones: 0, items: [], beasts: [] },
  };
}
function reopen(row: Row) {
  row.offerRevision++;
  for (const member of [row.sender, row.recipient]) {
    member.locked = false;
    member.confirmed = false;
  }
}
async function parties(
  tx: DbTransaction,
  actor: ActiveCultivatorRef,
  peerId: string,
) {
  const ids = [actor.cultivatorId, peerId];
  const read = () =>
    tx
      .select({
        id: cultivators.id,
        userId: cultivators.userId,
        name: cultivators.name,
        status: cultivators.status,
      })
      .from(cultivators)
      .where(inArray(cultivators.id, ids))
      .orderBy(cultivators.id);
  const initial = await read();
  if (initial.length !== 2) throw new ConflictException('请选择其他活跃道友');
  await lockSocialAccounts(
    tx,
    initial.map((p) => p.userId),
  );
  const all = await read();
  if (
    all.length !== 2 ||
    !all.some((p) => p.id === actor.cultivatorId && p.userId === actor.userId)
  )
    throw new ForbiddenException('当前角色已变化');
  return all;
}
async function checkContact(
  tx: DbTransaction,
  all: Awaited<ReturnType<typeof parties>>,
) {
  if (all.some((p) => p.status !== 'active'))
    throw new ConflictException('交易角色已失效');
  await assertSocialContactAllowed(tx, all[0].userId, all[1].userId);
  if (!(await areFriends(all[0].id, all[1].id, tx)))
    throw new ForbiddenException('仅可与好友交易');
}
async function notices(
  tx: DbTransaction,
  all: Awaited<ReturnType<typeof parties>>,
  row: Row,
) {
  const ids = [];
  for (const p of all) {
    const message = await createTransactionalMessage(
      {
        messageKey: 'social.notification',
        destination: socialNotificationSubject(p.userId),
        payload: {
          kind: 'trade',
          beastsChanged:
            row.status === 'completed' &&
            !!(row.sender.beasts.length || row.recipient.beasts.length),
          cultivatorId: p.id,
          tradeId: row.id,
          sequence: row.revision,
        },
      },
      tx,
    );
    ids.push(message.id);
  }
  return ids;
}
function dispatch(ids: string[]) {
  for (const id of ids)
    publishTransactionalMessageBestEffort(id, { source: 'friend-trade' });
}
@Injectable()
export class TradesService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: DbClient,
    @Inject(PresenceService) private readonly presence: PresenceService,
  ) {}

  private async owned(q: DbExecutor, actor: ActiveCultivatorRef, id: string) {
    const [row] = await q
      .select()
      .from(trades)
      .where(
        and(
          eq(trades.id, id),
          or(
            eq(trades.senderId, actor.cultivatorId),
            eq(trades.recipientId, actor.cultivatorId),
          ),
        ),
      );
    if (!row) throw new NotFoundException('未找到这笔交易');
    return row;
  }
  async read(actor: ActiveCultivatorRef, id: string): Promise<TradeDetails> {
    const row = await this.owned(this.db, actor, id);
    return {
      ...view(row),
      dailyRemaining: await dailyRemaining(
        this.db,
        actor.cultivatorId,
        new Date(),
      ),
    };
  }
  async current(actor: ActiveCultivatorRef): Promise<CurrentTrades> {
    const owner = actor.cultivatorId;
    const rows = await this.db
      .select({
        ...getTableColumns(trades),
        profile: {
          name: cultivators.name,
          gender: cultivators.gender,
          avatarId: cultivators.avatarId,
          status: cultivators.status,
          realm: cultivators.realm,
          realmStage: cultivators.realm_stage,
        },
      })
      .from(trades)
      .leftJoin(cultivators, eq(cultivators.id, trades.senderId))
      .where(liveTradesFor(owner))
      .orderBy(desc(trades.expiresAt), trades.id);
    const current =
      rows.find((row) => row.status === 'open') ??
      rows.find((row) => row.senderId === owner);
    return {
      trade: current ? view(current) : null,
      incoming: rows
        .filter((row) => row.status === 'invited' && row.recipientId === owner)
        .map((row) => ({
          id: row.id,
          senderId: row.senderId,
          senderName: row.profile?.name ?? row.sender.name,
          senderPortrait: publicCultivatorPortrait(row.profile),
          senderRealm: row.profile?.realm,
          senderRealmStage: row.profile?.realmStage,
          unread: !row.inviteReadAt,
          expiresAt: row.expiresAt.toISOString(),
          offerRevision: row.offerRevision,
        })),
    };
  }
  async markInvitesRead(actor: ActiveCultivatorRef, ids: string[]) {
    await this.db
      .update(trades)
      .set({ inviteReadAt: new Date() })
      .where(
        and(
          inArray(trades.id, ids),
          eq(trades.recipientId, actor.cultivatorId),
          eq(trades.status, 'invited'),
          isNull(trades.inviteReadAt),
          gt(trades.expiresAt, new Date()),
        ),
      );
  }
  async invite(
    actor: ActiveCultivatorRef,
    targetId: string,
    id: string,
    useTradeTalisman = false,
  ) {
    const run = (lease?: RedisLeaseContext) =>
      this.db.transaction(async (tx) => {
        const all = await parties(tx, actor, targetId);
        await checkContact(tx, all);
        const [prior] = await tx.select().from(trades).where(eq(trades.id, id));
        if (prior) {
          if (
            prior.senderId !== actor.cultivatorId ||
            prior.recipientId !== targetId
          )
            throw new ConflictException('交易申请编号已使用');
          return { row: prior, ids: [], changes: [] };
        }
        const existing = await tx
          .select()
          .from(trades)
          .where(liveTradesFor(actor.cultivatorId));
        const samePair = existing.find(
          (row) => row.senderId === targetId || row.recipientId === targetId,
        );
        if (samePair) return { row: samePair, ids: [], changes: [] };
        if (existing.some((row) => row.status === 'open'))
          throw new ConflictException('已有交易进行中，请稍后再试');
        if (existing.some((row) => row.senderId === actor.cultivatorId))
          throw new ConflictException('请先处理已发出的交易申请');
        if (
          !(await this.presence.getOnlineCultivatorIds([targetId])).has(
            targetId,
          )
        )
          throw new ConflictException('道友当前离线');
        const resources: ResourceChangeDescriptor[] = [];
        if (!(await dailyRemaining(tx, actor.cultivatorId, new Date()))) {
          const talismans = (
            await findBagTalisman(
              actor.cultivatorId,
              TRADE_RESET_TALISMAN_SCENARIO,
              tx,
            )
          ).filter(
            (item) =>
              item.spec.kind === 'talisman' &&
              item.spec.sessionMode === 'consume_on_action',
          );
          if (!lease || !talismans.length)
            throw new ConflictException({
              code: 'ACTIVE_TRADES_EXHAUSTED',
              message: '今日主动交易次数已用尽',
              talismanCount: talismans.reduce(
                (sum, item) => sum + item.quantity,
                0,
              ),
            });
          const [busy] = await tx
            .select({ id: trades.id })
            .from(trades)
            .where(and(liveTradesFor(targetId), eq(trades.status, 'open')))
            .limit(1);
          if (busy) throw new ConflictException('对方正在交易，通商符未消耗');
          const used = await consumeBagItemInTransaction(
            { actor, consumableId: talismans[0].id, quantity: 1 },
            tx,
            lease,
          );
          resources.push(...used.resourceChanges);
        }
        const sender = all.find((p) => p.id === actor.cultivatorId)!;
        const peer = all.find((p) => p.id === targetId)!;
        const [row] = await tx
          .insert(trades)
          .values({
            id,
            senderId: sender.id,
            recipientId: peer.id,
            sender: side(sender.id, sender.name),
            recipient: side(peer.id, peer.name),
            status: 'invited',
            expiresAt: new Date(Date.now() + inviteMs),
          })
          .returning();
        const changes = resources.length
          ? (
              await resourceEventCommitter.commit(tx, {
                source: 'friend_trade',
                actor,
                scopeDefaults: {
                  cultivatorId: actor.cultivatorId,
                  accountId: actor.userId,
                },
                changes: resources,
                requestId: id,
              })
            ).changes
          : [];
        const ids = await notices(tx, all, row);
        lease?.assertHeld();
        return { row, ids, changes };
      });
    const result = useTradeTalisman
      ? await withRedisLock(
          {
            key: redisLockKeys.cultivatorMutation(actor.cultivatorId),
            context: 'trade-reset',
          },
          run,
        )
      : await run();
    publishResourceEvents(result.changes);
    dispatch(result.ids);
    return view(result.row);
  }
  async mutate(
    actor: ActiveCultivatorRef,
    id: string,
    command: TradeAction | TradeEdit,
  ) {
    const initial = await this.owned(this.db, actor, id);
    const peerId =
      initial.senderId === actor.cultivatorId
        ? initial.recipientId
        : initial.senderId;
    const run = (assertHeld?: () => void) =>
      this.db.transaction(async (tx) => {
        const all = await parties(tx, actor, peerId);
        const [row] = await tx
          .select()
          .from(trades)
          .where(eq(trades.id, id))
          .for('update');
        if (!row) throw new NotFoundException('未找到这笔交易');
        const fingerprint = createHash('sha256')
          .update(JSON.stringify([id, command]))
          .digest('hex');
        const source = 'friend_trade';
        const previous = await findPlayerMutationRequest(
          actor.cultivatorId,
          source,
          command.requestId,
          tx,
        );
        if (previous && previous.requestFingerprint !== fingerprint)
          throw new ConflictException('操作编号已使用');
        if (previous || !active(row) || view(row).status === 'expired')
          return { row, ids: [], changes: [] };
        const action = 'action' in command ? command.action : 'edit';
        const mine =
          actor.cultivatorId === row.senderId ? row.sender : row.recipient;
        const other = mine === row.sender ? row.recipient : row.sender;
        const resources: ResourceChangeDescriptor[] = [];
        if (!['reject', 'cancel'].includes(action)) await checkContact(tx, all);
        if (action === 'cancel') row.status = 'cancelled';
        else if (action === 'accept' || action === 'reject') {
          if (row.status !== 'invited' || mine !== row.recipient)
            throw new ConflictException('邀请状态已变化');
          if (action === 'accept') {
            await checkDailyLimit(tx, row.senderId, new Date());
            const members = [row.senderId, row.recipientId];
            await expireFriendTrades(tx, members);
            if (row.expiresAt.getTime() <= Date.now())
              throw new ConflictException('这条交易申请已过期');
            const occupied = await tx
              .select({ id: seats.cultivatorId })
              .from(seats)
              .where(inArray(seats.cultivatorId, members))
              .limit(1);
            if (occupied.length)
              throw new ConflictException('已有交易进行中，请稍后再试');
            await tx
              .insert(seats)
              .values(
                members.map((cultivatorId) => ({ cultivatorId, tradeId: id })),
              );
          }
          row.status = action === 'accept' ? 'open' : 'rejected';
        } else {
          if (
            row.status !== 'open' ||
            command.offerRevision !== row.offerRevision
          )
            throw new ConflictException('报价已变化，请重新核对');
          row.notice = null;
          if ('offer' in command) {
            if (mine.locked) throw new ConflictException('请先重新编辑报价');
            Object.assign(mine, await previewOffer(tx, mine.id, command.offer));
            reopen(row);
          } else if (action === 'unlock') {
            if (!mine.locked) throw new ConflictException('报价尚未锁定');
            reopen(row);
          } else if (action === 'lock') {
            assertTradeOfferLimits(mine.offer);
            if (
              ![mine, other].some(
                (p) => p.offer.stones || p.items.length || p.beasts.length,
              )
            )
              throw new ConflictException('请先放入交易资产');
            mine.locked = true;
          } else if (action === 'confirm') {
            if (!mine.locked || !other.locked)
              throw new ConflictException('请等待双方锁定报价');
            mine.confirmed = true;
            if (other.confirmed) {
              try {
                const completedAt = new Date();
                await checkDailyLimit(tx, row.senderId, completedAt);
                resources.push(
                  ...(await tx.transaction((savepoint) =>
                    settleTrade(savepoint, [row.sender, row.recipient]),
                  )),
                );
                row.status = 'completed';
                row.completedAt = completedAt;
              } catch (error) {
                if (!(
                  error instanceof ConflictException ||
                  error instanceof InventoryError ||
                  error instanceof InventoryRuleError
                ))
                  throw error;
                reopen(row);
                row.notice = error.message;
              }
            }
          }
        }
        row.revision++;
        if (row.status === 'open')
          row.expiresAt = new Date(Date.now() + editingMs);
        await tx
          .update(trades)
          .set({
            sender: row.sender,
            recipient: row.recipient,
            revision: row.revision,
            offerRevision: row.offerRevision,
            expiresAt: row.expiresAt,
            completedAt: row.completedAt,
            notice: row.notice,
            status: row.status,
          })
          .where(eq(trades.id, id));
        if (!active(row)) await tx.delete(seats).where(eq(seats.tradeId, id));
        const { changes } = await resourceEventCommitter.commit(tx, {
          source,
          actor,
          changes: resources,
          requestId: command.requestId,
        });
        await insertPlayerMutationRequest(
          {
            cultivatorId: actor.cultivatorId,
            source,
            requestId: command.requestId,
            requestFingerprint: fingerprint,
            result: { tradeId: id },
          },
          tx,
        );
        const ids = await notices(tx, all, row);
        assertHeld?.();
        return { row, ids, changes };
      });
    const result =
      'action' in command && command.action === 'confirm'
        ? await withRedisLock(
            {
              keys: [initial.senderId, initial.recipientId]
                .map(redisLockKeys.cultivatorMutation)
                .sort(),
              context: 'friend-trade',
            },
            (lease) => run(lease.assertHeld),
          )
        : await run();
    dispatch(result.ids);
    publishResourceEvents(result.changes);
    return view(result.row);
  }
}
