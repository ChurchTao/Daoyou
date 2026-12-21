import {
  serializeShareContent,
  type ShareContent,
  type ShareSelection,
} from '@daoyou/contracts/sharing';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { type SummonedBeast } from '@daoyou/game-domain/beasts';
import { beastOriginName } from '@daoyou/game-rules/beasts/growth';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';
import { HttpException } from '@nestjs/common';
import { getSectCombatView } from '@server/combat/application/CombatV6BuildService.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { DbTransaction } from '@server/lib/drizzle/db.js';
import {
  cultivatorAvatars,
  cultivatorBeasts,
  cultivators,
  preHeavenFates,
  spiritualRoots,
} from '@server/lib/drizzle/schema.js';
import { beastFromRow } from '@server/lib/repositories/combatV6BeastRepository.js';
import { and, eq, isNull } from 'drizzle-orm';
import { createHash } from 'node:crypto';

export function stalePreview(): never {
  throw new HttpException('分享资料已变动，请重新预览', 409);
}

async function ownedBeast(tx: DbTransaction, owner: string, id: string) {
  const [row] = await tx
    .select()
    .from(cultivatorBeasts)
    .where(
      and(
        eq(cultivatorBeasts.cultivatorId, owner),
        eq(cultivatorBeasts.id, id),
      ),
    );
  if (!row) stalePreview();
  return beastFromRow(row);
}

function appearance(beast: SummonedBeast) {
  const species = BEAST_SPECIES.find((s) => s.id === beast.speciesId);
  if (!species) stalePreview();
  return {
    speciesId: beast.speciesId,
    speciesName: species.name,
    name: beast.name,
    isMutant: !!beast.isMutant,
  };
}

export async function readShare(
  tx: DbTransaction,
  actor: ActiveCultivatorRef,
  input: ShareSelection,
) {
  const { cultivatorId, userId } = actor;
  const [c] = await tx
    .select({
      name: cultivators.name,
      title: cultivators.title,
      origin: cultivators.origin,
      personality: cultivators.personality,
      background: cultivators.background,
      realm: cultivators.realm,
      realmStage: cultivators.realm_stage,
      createdAt: cultivators.createdAt,
      gender: cultivators.gender,
      avatarId: cultivators.avatarId,
    })
    .from(cultivators)
    .where(
      and(
        eq(cultivators.id, cultivatorId),
        eq(cultivators.userId, userId),
        eq(cultivators.status, 'active'),
      ),
    );
  if (!c) stalePreview();
  let content: ShareContent;
  let beast: SummonedBeast | undefined;
  if (input.template === 'beast_aptitude_v1') {
    beast = await ownedBeast(tx, cultivatorId, input.beastId);
    const { attack, defense, health, mana, speed } = beast.aptitudes;
    content = {
      template: input.template,
      display: {
        ...appearance(beast),
        identity: beastOriginName(beast),
        level: beast.level,
        growth: beast.growth.toFixed(3),
        aptitudes: { attack, defense, health, mana, speed },
        skills: beast.skills.map((id) => ({
          id,
          name: beastSkillPresentation(id).name,
        })),
        ownerName: c.name,
      },
    };
  } else {
    if (c.avatarId) {
      // Avatar collections belong to the account; the character selects the equipped image.
      const [avatar] = await tx
        .select({ id: cultivatorAvatars.id })
        .from(cultivatorAvatars)
        .where(
          and(
            eq(cultivatorAvatars.id, c.avatarId),
            eq(cultivatorAvatars.userId, userId),
            eq(cultivatorAvatars.status, 'ready'),
            isNull(cultivatorAvatars.deletedAt),
          ),
        );
      if (!avatar) stalePreview();
    }
    const elements = await tx
      .select({
        element: spiritualRoots.element,
        strength: spiritualRoots.strength,
      })
      .from(spiritualRoots)
      .where(eq(spiritualRoots.cultivatorId, cultivatorId));
    const roots = [...new Set(elements.map((r) => r.element))].sort();
    // Older clients never disclosed the additional profile fields.
    const fates = input.includeProfile
      ? await tx
          .select({
            name: preHeavenFates.name,
            quality: preHeavenFates.quality,
          })
          .from(preHeavenFates)
          .where(eq(preHeavenFates.cultivatorId, cultivatorId))
          .orderBy(preHeavenFates.createdAt, preHeavenFates.id)
      : [];
    const profile = input.includeProfile
      ? {
          origin: c.origin?.trim() || undefined,
          personality: c.personality?.trim().slice(0, 2000) || undefined,
          background: c.background?.trim().slice(0, 8000) || undefined,
          fates: fates.length
            ? fates.map(({ name, quality }) => ({
                name,
                quality: quality || undefined,
              }))
            : undefined,
          rootStrengths: roots.length
            ? roots.map((element) => ({
                element,
                strength: Math.max(
                  0,
                  ...elements
                    .filter((r) => r.element === element)
                    .map((r) => r.strength),
                ),
              }))
            : undefined,
        }
      : {};
    const sect = await getSectCombatView(cultivatorId, tx);
    const path = sect.paths.find((p) => p.id === sect.activePathId)?.name;
    const now = Date.now();
    const day = (ms: number) => Math.floor((ms + 8 * 3600000) / 86400000);
    const start = c.createdAt?.getTime();
    content = {
      template: input.template,
      display: {
        name: c.name,
        realm: c.realm,
        realmStage: c.realmStage,
        ...(start && start > 0 && start <= now
          ? { cultivationDays: day(now) - day(start) + 1 }
          : {}),
        ...(sect.sectName
          ? {
              sect: {
                id: input.includeProfile ? sect.sectId : undefined,
                name: sect.sectName,
                path,
              },
            }
          : {}),
        avatar: c.avatarId
          ? { type: 'custom', avatarId: c.avatarId }
          : { type: 'default', gender: c.gender === '女' ? '女' : '男' },
        ...(c.title?.trim() ? { title: c.title.trim() } : {}),
        ...profile,
        ...(roots.length ? { roots } : {}),
      },
    };
  }
  const contentHash = createHash('sha256')
    .update(serializeShareContent(content))
    .digest('hex');
  const previewVersion = createHash('sha256')
    .update(
      JSON.stringify([cultivatorId, beast?.id, beast?.revision, contentHash]),
    )
    .digest('hex');
  return {
    content,
    contentHash,
    previewVersion,
    subjectId:
      input.template === 'beast_aptitude_v1' ? input.beastId : cultivatorId,
  };
}
