import type {
  AutoSharePreview,
  AutoShareRequest,
  AutoShareResults,
} from '@daoyou/contracts/combat/auto';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import {
  AutoShareSchema,
  snapshotAutoPlan,
} from '@daoyou/game-domain/combat/auto';
import { validateAutoPolicyV2 } from '@daoyou/game-rules/combat/auto';
import { db } from '@server/lib/drizzle/db.js';
import { autoStrategyShares as shares } from '@server/lib/drizzle/schema.js';
import { lockCultivatorForStateMutation } from '@server/lib/repositories/playerStateRepository.js';
import { and, desc, eq, sql } from 'drizzle-orm';
import { createHash, randomInt } from 'node:crypto';
import {
  AutoStrategyError,
  autoStrategySettings,
  checkStrategyRevision,
} from './CombatV6AutoStrategyService.js';

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const group = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join(
      '',
    );
  return `DY-${group()}-${group()}`;
}

export async function shareAutoStrategy(
  owner: string,
  input: AutoShareRequest,
): Promise<AutoShareResults[keyof AutoShareResults]> {
  const own = eq(shares.cultivatorId, owner);
  if (input.op === 'list') {
    const rows = await db
      .select({
        code: shares.code,
        name: sql<string>`${shares.snapshot}->>'name'`,
        createdAt: shares.createdAt,
      })
      .from(shares)
      .where(own)
      .orderBy(desc(shares.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }
  if (input.op === 'revoke') {
    const [removed] = await db
      .delete(shares)
      .where(and(own, eq(shares.code, input.code)))
      .returning({ code: shares.code });
    if (!removed) throw new AutoStrategyError('未找到可撤销的分享码');
    return removed;
  }
  if (input.op === 'preview') {
    const [row] = await db
      .select({ snapshot: shares.snapshot })
      .from(shares)
      .where(eq(shares.code, input.code));
    if (!row) throw new AutoStrategyError('分享码不存在或已撤销');
    const parsed = AutoShareSchema.safeParse(row.snapshot);
    if (!parsed.success)
      throw new AutoStrategyError('战术版本已失效，请重新获取分享码');
    const snapshot = parsed.data;
    const sect = Object.values(COMBAT_V6_SECT_DEFINITIONS).find(
      (s) => s.id === snapshot.sectId,
    );
    const path = sect?.paths.find((p) => p.id === snapshot.pathId);
    if (!sect || !path) throw new AutoStrategyError('分享的流派已失效');
    const view = await autoStrategySettings(owner, db);
    checkStrategyRevision(view, input);
    const preview: AutoSharePreview = {
      name: snapshot.name,
      sectName: sect.name,
      pathName: path.name,
      characterRules: snapshot.character.rules.length,
      commonRules: snapshot.common.rules.length,
      issues: [],
    };
    if (view.sectId !== snapshot.sectId || view.pathId !== snapshot.pathId)
      return preview;
    const names = new Map(
      sect.skills.map(({ definition }) => [definition.id, definition.name]),
    );
    for (const key of ['character', 'common'] as const) {
      for (const issue of validateAutoPolicyV2(
        snapshot[key],
        view[key],
        names,
      )) {
        const index = /^rules\[(\d+)\]/.exec(issue.path)?.[1];
        const location =
          index === undefined ? '技能权限' : `第 ${Number(index) + 1} 条`;
        preview.issues.push(
          `${key === 'character' ? '人物' : '灵兽默认'} · ${location} · ${issue.message}`,
        );
      }
    }
    return { ...preview, snapshot };
  }
  return db.transaction(async (tx) => {
    await lockCultivatorForStateMutation(tx, owner);
    const view = await autoStrategySettings(owner, tx);
    const book = checkStrategyRevision(view, input);
    const plan = book.slots[input.slot];
    if (!plan) throw new AutoStrategyError('请先保存这套战术');
    const snapshot = snapshotAutoPlan(view.sectId, view.pathId, plan);
    const digest = createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex');
    for (let attempt = 0; attempt < 3; attempt++) {
      const [created] = await tx
        .insert(shares)
        .values({ cultivatorId: owner, code: newCode(), digest, snapshot })
        .onConflictDoNothing()
        .returning({ code: shares.code });
      if (created) return created;
      const [existing] = await tx
        .select({ code: shares.code })
        .from(shares)
        .where(and(own, eq(shares.digest, digest)));
      if (existing) return existing;
    }
    throw new AutoStrategyError('未能生成分享码，请重试');
  });
}
