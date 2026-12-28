import type {
  AssistantDirectory,
  AssistantInfo,
  AssistantPurchase,
  AssistantSave,
} from '@daoyou/contracts/assistants';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import {
  type AssistantPreset,
  AssistantBookSchema,
  assistantId,
  emptyAssistantBook,
} from '@daoyou/game-domain/assistants';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  assistantAccess,
  assistantWeek,
  reviseAssistantBook,
  weeklyAssistants,
} from '@daoyou/game-rules/assistants';
import { resolveAssistantSlots } from '@daoyou/game-rules/assistants/recommend';
import { projectAssistant } from '@daoyou/game-rules/combat/assistants';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { readCultivatorRealm } from '@server/cultivator/facts.js';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type {
  DbClient,
  DbExecutor,
  DbTransaction,
} from '@server/lib/drizzle/db.js';
import {
  assistantBooks,
  assistantUnlocks,
  assistantWeeks,
  cultivators,
} from '@server/lib/drizzle/schema.js';
import { playerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { resourceEngine } from '@server/player/application/state/ResourceEngine.js';
import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';
import { and, desc, eq, lt } from 'drizzle-orm';

async function currentWeek(tx: DbExecutor) {
  const period = assistantWeek(new Date());
  const read = async () =>
    (
      await tx
        .select()
        .from(assistantWeeks)
        .where(eq(assistantWeeks.week, period.week))
    )[0];
  let row = await read();
  if (!row) {
    const [last] = await tx
      .select()
      .from(assistantWeeks)
      .where(lt(assistantWeeks.week, period.week))
      .orderBy(desc(assistantWeeks.week))
      .limit(1);
    let ids: string[];
    try {
      ids = weeklyAssistants(period.week, last?.ids ?? []);
    } catch (error) {
      Logger.error(error, 'AssistantRotation');
      ids = ASSISTANT_PACK.weekly.fallback;
    }
    // 多实例同时首次读取时，一律使用数据库胜出的那份名单。
    await tx
      .insert(assistantWeeks)
      .values({ week: period.week, revision: ASSISTANT_PACK.revision, ids })
      .onConflictDoNothing();
    row = await read();
  }
  return { ...period, ids: assistantId.array().parse(row.ids) };
}

async function owner(tx: DbTransaction, actor: ActiveCultivatorRef) {
  const [row] = await tx
    .select({ reputation: cultivators.reputation })
    .from(cultivators)
    .where(
      and(
        eq(cultivators.id, actor.cultivatorId),
        eq(cultivators.userId, actor.userId),
        eq(cultivators.status, 'active'),
      ),
    )
    .for('share');
  if (!row) throw new ForbiddenException({ error: '当前角色不可用' });
  return row;
}
async function readBook(tx: DbExecutor, id: string) {
  const [row] = await tx
    .select()
    .from(assistantBooks)
    .where(eq(assistantBooks.cultivatorId, id));
  return row ? AssistantBookSchema.parse(row.book) : emptyAssistantBook();
}
async function ownedIds(tx: DbExecutor, id: string) {
  const rows = await tx
    .select({ id: assistantUnlocks.assistantId })
    .from(assistantUnlocks)
    .where(eq(assistantUnlocks.cultivatorId, id));
  return rows.map((row) => row.id);
}

/** 仅在开战事务内解析有效席位。本场替补不改写预设。 */
export async function activeAssistantSlots(
  tx: DbTransaction,
  id: string,
): Promise<AssistantPreset['slots']> {
  const book = await readBook(tx, id);
  if (book.active === null) return [null, null, null];
  const slots = book.presets[book.active].slots;
  if (slots.every((slot) => slot === null)) return slots;
  const { ids } = await currentWeek(tx);
  const owned = await ownedIds(tx, id);
  const catalog = ASSISTANT_PACK.characters.map((c) => ({
    ...c,
    ...assistantAccess(c, ids, owned),
  }));
  return resolveAssistantSlots(slots, catalog);
}

@Injectable()
export class AssistantsService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: DbClient) {}
  list(actor: ActiveCultivatorRef): Promise<AssistantDirectory> {
    return this.db.transaction(async (tx) => {
      await owner(tx, actor);
      const { week, expiresAt, ids } = await currentWeek(tx);
      const owned = await ownedIds(tx, actor.cultivatorId);
      const book = await readBook(tx, actor.cultivatorId);
      return {
        week,
        expiresAt,
        revision: ASSISTANT_PACK.revision,
        book,
        characters: ASSISTANT_PACK.characters.map((c) => ({
          id: c.id,
          personId: c.personId,
          name: c.name,
          role: c.role,
          behavior: c.behavior,
          avatarIcon: c.avatarIcon,
          identity: c.identity,
          ...assistantAccess(c, ids, owned),
        })),
      };
    });
  }
  async detail(actor: ActiveCultivatorRef, id: string): Promise<AssistantInfo> {
    const entry = ASSISTANT_PACK.characters.find(
      (c) => c.id === id && c.status !== 'disabled',
    );
    if (!entry) throw new NotFoundException({ error: '道友暂不可用' });
    const { realm, realmStage } = await this.db.transaction(async (tx) => {
      await owner(tx, actor);
      return readCultivatorRealm(actor.cultivatorId, tx);
    });
    const level = getRealmStageLevel(realm, realmStage);
    const { unit } = projectAssistant(level, id);
    const {
      maxHp,
      maxMp,
      physicalAtk,
      magicAtk,
      physicalDef,
      magicDef,
      speed,
      healPower,
      sealHit,
      sealResist,
    } = unit.attrs;
    return {
      realm,
      realmStage,
      level,
      biography: entry.biography,
      stats: {
        maxHp,
        maxMp,
        physicalAtk,
        magicAtk,
        physicalDef,
        magicDef,
        speed,
        healPower,
        sealHit,
        sealResist,
      },
      skills: [...entry.activeSkillIds, ...entry.passiveSkillIds].map(
        (skillId) => {
          const skill = unit.skillOverrides!.find((s) => s.id === skillId)!;
          const summary = {
            id: skill.id,
            icon: ASSISTANT_PACK.skillIcons[skillId],
            name: skill.name,
            description: skill.description ?? '',
          };
          if (entry.passiveSkillIds.includes(skillId))
            return { ...summary, kind: 'passive' as const };
          return {
            ...summary,
            kind: 'active' as const,
            costMp: skill.costMp,
            costHp: skill.costHp,
            cooldownRounds: skill.cooldownRounds,
            initialCooldownRounds: skill.initialCooldownRounds,
          };
        },
      ),
    };
  }
  async purchase(actor: ActiveCultivatorRef, input: AssistantPurchase) {
    const { userId, cultivatorId } = actor;
    const { id, expectedPrice, requestId } = input;
    return toPlayerStateMutationResponse(
      await playerCommandExecutor.executeWithLock({
        userId,
        cultivatorId,
        source: 'assistant_purchase',
        allowEmpty: true,
        idempotency: {
          key: requestId,
          fingerprint: JSON.stringify([id, expectedPrice]),
        },
        command: async (tx) => {
          const { reputation } = await owner(tx, actor);
          if ((await ownedIds(tx, cultivatorId)).includes(id))
            return {
              result: { id, spent: 0 },
              resourceChanges: [],
            };
          const entry = ASSISTANT_PACK.characters.find(
            (c) => c.id === id && c.status === 'active',
          );
          if (!entry)
            throw new ConflictException({ error: '该道友暂不可结识' });
          if (entry.price !== expectedPrice)
            throw new ConflictException({
              error: '声望价格已变更，请重新确认',
            });
          if (reputation < entry.price)
            throw new ConflictException({
              error: '声望不足',
              shortfall: entry.price - reputation,
            });
          const applied = await resourceEngine.applyInTransaction({
            tx,
            userId,
            cultivatorId,
            consume: [{ type: 'reputation', value: entry.price }],
          });
          if (!applied.success || applied.settlement?.reputation == null)
            throw new ConflictException({ error: '声望结算失败' });
          await tx.insert(assistantUnlocks).values({
            cultivatorId,
            assistantId: id,
            source: 'reputation',
            price: entry.price,
          });
          const remaining = applied.settlement.reputation;
          return {
            result: { id, spent: entry.price },
            resourceChanges: [
              {
                resourceTopic: 'player.currency',
                eventType: 'currency.reputation.spent',
                operation: 'merge',
                payload: { reputation: remaining },
              },
            ],
          };
        },
      }),
    );
  }
  async save(actor: ActiveCultivatorRef, input: AssistantSave) {
    const { userId, cultivatorId } = actor;
    return toPlayerStateMutationResponse(
      await playerCommandExecutor.executeWithLock({
        userId,
        cultivatorId,
        source: 'assistant_preset',
        allowEmpty: true,
        idempotency: {
          key: input.requestId,
          fingerprint: JSON.stringify(input),
        },
        command: async (tx) => {
          await owner(tx, actor);
          const book = await readBook(tx, cultivatorId);
          const { ids } = await currentWeek(tx);
          const result = reviseAssistantBook(
            book,
            input,
            ids,
            await ownedIds(tx, cultivatorId),
          );
          if (!result.book)
            throw new ConflictException({ error: result.error, book });
          await tx
            .insert(assistantBooks)
            .values({ cultivatorId, book: result.book })
            .onConflictDoUpdate({
              target: assistantBooks.cultivatorId,
              set: { book: result.book },
            });
          return { result: result.book, resourceChanges: [] };
        },
      }),
    );
  }
}
