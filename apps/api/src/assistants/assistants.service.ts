import type {
  AssistantDirectory,
  AssistantInfo,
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
import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';

export async function currentAssistantWeek(tx: DbExecutor) {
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
    .select({ id: cultivators.id })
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
  const { ids } = await currentAssistantWeek(tx);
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
      const { week, expiresAt, ids } = await currentAssistantWeek(tx);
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
          avatarIcon: c.avatarIcon,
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
    const { unit, behavior, previews } = projectAssistant(level, id);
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
      behavior,
      specialty: entry.specialty,
      summary: entry.summary,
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
      skills: [
        ...unit.skills!,
        ...previews.map((s) => s.id),
        ...entry.passiveSkillIds,
      ].map((skillId) => {
        const skill =
          unit.skillOverrides!.find((s) => s.id === skillId) ??
          previews.find((s) => s.id === skillId)!;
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
      }),
    };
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
          const { ids } = await currentAssistantWeek(tx);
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

/** 天骄榜双方共用同一周免名单，缺员保留空位，不自动替换。 */
export async function rankingAssistants(
  tx: DbExecutor,
  ids: string[],
  free: readonly string[],
) {
  const lineups = new Map<string, (string | null)[]>();
  if (!ids.length) return lineups;
  const books = await tx
    .select()
    .from(assistantBooks)
    .where(inArray(assistantBooks.cultivatorId, ids));
  const active = books.flatMap((row) => {
    const book = AssistantBookSchema.parse(row.book);
    if (book.active === null) return [];
    const slots = book.presets[book.active].slots;
    return slots.some(Boolean)
      ? [{ cultivatorId: row.cultivatorId, slots }]
      : [];
  });
  if (!active.length) return lineups;
  const unlocks = await tx
    .select({
      owner: assistantUnlocks.cultivatorId,
      id: assistantUnlocks.assistantId,
    })
    .from(assistantUnlocks)
    .where(
      inArray(
        assistantUnlocks.cultivatorId,
        active.map((row) => row.cultivatorId),
      ),
    );
  const owned = new Map<string, string[]>();
  for (const row of unlocks) {
    const list = owned.get(row.owner) ?? [];
    list.push(row.id);
    owned.set(row.owner, list);
  }
  for (const row of active) {
    lineups.set(
      row.cultivatorId,
      row.slots.map((id) => {
        const c = ASSISTANT_PACK.characters.find((entry) => entry.id === id);
        return c &&
          assistantAccess(c, free, owned.get(row.cultivatorId) ?? []).available
          ? c.id
          : null;
      }),
    );
  }
  return lineups;
}
