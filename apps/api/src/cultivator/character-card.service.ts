import { hasBlacklisted } from '@server/social/application/socialVisibility.js';
import type { RealmStage, RealmType } from '@daoyou/constants/realms';
import type { AchievementView } from '@daoyou/contracts/achievements';
import {
  CharacterCardSelectionSchema,
  type CharacterCard,
  type CharacterCardEquipment,
  type CharacterCardSelection,
  type CharacterCardSettings,
  type CharacterCardSettingsView,
} from '@daoyou/contracts/player/card';
import { CHARACTER_MANUALS_V1 } from '@daoyou/game-content/manuals';
import { getSectOrganizationDefinition } from '@daoyou/game-content/sect-organization/definitions';
import { beastTradePreview } from '@daoyou/game-domain/beasts';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { DAO_EQUIPMENT_SLOTS } from '@daoyou/game-domain/equipment';
import { getBodyCultivationSummary } from '@daoyou/game-rules/body-cultivation/progress';
import { normalizeMarrowWashState } from '@daoyou/game-rules/body-cultivation/training';
import { InventoryEquipmentSchema } from '@daoyou/game-rules/inventory/equipment';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import {
  readAchievementCatalogue,
  syncAchievements,
} from '@server/achievements/achievement-ledger.js';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { DbClient, DbExecutor } from '@server/lib/drizzle/db.js';
import {
  cultivatorBeasts,
  cultivators,
  inventoryItems,
  sectMemberships,
  spiritualRoots,
  sponsorshipMeritProfiles,
} from '@server/lib/drizzle/schema.js';
import {
  readCharacterEquipment,
  readCharacterManuals,
} from '@server/lib/repositories/characterLoadoutRepository.js';
import { beastFromRow } from '@server/lib/repositories/combatV6BeastRepository.js';
import { playerCommandExecutor } from '@server/player/application/state/CommandExecutors.js';
import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';
import {
  assertSocialAccountsAvailable,
  lockSocialAccounts,
} from '@server/social/application/SocialTransaction.js';
import { enqueueSocialNotification } from '@server/social/social-notifications.js';
import { and, eq, inArray } from 'drizzle-orm';
import { readAvatarLikes } from './avatar/avatar-likes.js';

function selectionOf(settings: unknown): CharacterCardSelection {
  const value = settings as { profileCard?: unknown } | null;
  return CharacterCardSelectionSchema.parse(
    value?.profileCard ?? {
      equipmentIds: [],
      beastIds: [],
      revision: 0,
    },
  );
}

@Injectable()
export class CharacterCardService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly database: DbClient) {}

  private async read(cultivatorId: string, q: DbExecutor, ownerId?: string) {
    const [row] = await q
      .select({
        id: cultivators.id,
        userId: cultivators.userId,
        name: cultivators.name,
        title: cultivators.title,
        avatarId: cultivators.avatarId,
        gender: cultivators.gender,
        realm: cultivators.realm,
        realmStage: cultivators.realm_stage,
        background: cultivators.background,
        condition: cultivators.condition,
        gameSettings: cultivators.gameSettings,
      })
      .from(cultivators)
      .where(
        and(
          eq(cultivators.id, cultivatorId),
          eq(cultivators.status, 'active'),
          ownerId ? eq(cultivators.userId, ownerId) : undefined,
        ),
      )
      .limit(1);
    if (!row)
      throw new HttpException({ error: '角色已离开此间，无法查看名片' }, 404);
    return row;
  }

  private async equipment(
    cultivatorId: string,
    q: DbExecutor,
    ids: string[],
  ): Promise<CharacterCardEquipment[]> {
    if (!ids.length) return [];
    const rows = await q
      .select({
        id: inventoryItems.id,
        definitionId: inventoryItems.definitionId,
        instanceData: inventoryItems.instanceData,
        quantity: inventoryItems.quantity,
      })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.cultivatorId, cultivatorId),
          eq(inventoryItems.definitionId, 'equipment.v6'),
          inArray(inventoryItems.id, ids),
        ),
      )
      .orderBy(inventoryItems.createdAt, inventoryItems.id);
    return rows.map((row) => {
      const instanceData = InventoryEquipmentSchema.parse(row.instanceData);
      return { ...row, name: instanceData.name, instanceData };
    });
  }

  private async beasts(cultivatorId: string, q: DbExecutor, ids: string[]) {
    if (!ids.length) return [];
    const rows = await q
      .select()
      .from(cultivatorBeasts)
      .where(
        and(
          eq(cultivatorBeasts.cultivatorId, cultivatorId),
          inArray(cultivatorBeasts.id, ids),
        ),
      )
      .orderBy(cultivatorBeasts.createdAt, cultivatorBeasts.id);
    return rows.map((row) => ({
      id: row.id,
      ...beastTradePreview(beastFromRow(row)),
    }));
  }

  private async build(
    row: Awaited<ReturnType<CharacterCardService['read']>>,
    q: DbExecutor,
    viewerId: string,
    catalogue?: readonly AchievementView[],
  ): Promise<CharacterCard> {
    const selected = selectionOf(row.gameSettings);
    const achievements =
      catalogue ?? (await readAchievementCatalogue(q, row.id));
    const equipment = await this.equipment(row.id, q, selected.equipmentIds);
    const beasts = await this.beasts(row.id, q, selected.beastIds);
    const [membership] = await q
      .select({ sectId: sectMemberships.sectId })
      .from(sectMemberships)
      .where(
        and(
          eq(sectMemberships.cultivatorId, row.id),
          eq(sectMemberships.status, 'active'),
        ),
      )
      .limit(1);
    const [merit] = await q
      .select({ tier: sponsorshipMeritProfiles.highestTier })
      .from(sponsorshipMeritProfiles)
      .where(
        and(
          eq(sponsorshipMeritProfiles.cultivatorId, row.id),
          eq(sponsorshipMeritProfiles.isPublic, true),
        ),
      )
      .limit(1);
    const roots = await q
      .select({ element: spiritualRoots.element, grade: spiritualRoots.grade })
      .from(spiritualRoots)
      .where(eq(spiritualRoots.cultivatorId, row.id))
      .orderBy(spiritualRoots.createdAt, spiritualRoots.id);
    const condition = row.condition as CultivatorCondition;
    const { tracks } = getBodyCultivationSummary(condition);
    const manuals = await readCharacterManuals(row.id, q);
    const equipped = await readCharacterEquipment(row.id, q);
    const avatarLikes = row.avatarId
      ? await readAvatarLikes(q, row.avatarId, row.userId, viewerId)
      : undefined;
    return {
      id: row.id,
      name: row.name,
      title: row.title,
      gender: row.gender,
      avatarId: row.avatarId,
      avatarLikes,
      blacklistedByMe:
        viewerId !== row.userId && (await hasBlacklisted(q, viewerId, row.userId)),
      realm: row.realm as RealmType,
      realmStage: row.realmStage as RealmStage,
      sectName: membership
        ? getSectOrganizationDefinition(membership.sectId).name
        : null,
      background: row.background,
      sponsorshipTier: merit?.tier ?? null,
      equipment: selected.equipmentIds.flatMap((id) =>
        equipment.filter((item) => item.id === id),
      ),
      beasts: selected.beastIds.flatMap((id) =>
        beasts.filter((beast) => beast.id === id),
      ),
      achievements: selected.achievementIds.flatMap((id) =>
        achievements
          .filter(
            (achievement) => achievement.id === id && achievement.unlocked,
          )
          .map(
            ({ id: achievementId, name, description, category, seriesId }) => ({
              id: achievementId,
              category,
              seriesId,
              name,
              description,
            }),
          ),
      ),
      spiritualRoots: roots,
      training: [
        ...tracks.map(({ key, name, level }) => ({ key, name, level })),
        {
          key: 'marrow_wash',
          name: '洗髓',
          level: normalizeMarrowWashState(condition).level,
        },
      ],
      equippedManuals: manuals.build.slots
        .toSorted((a, b) => a.slot - b.slot)
        .flatMap(({ slot, manualId }) => {
          const definition = CHARACTER_MANUALS_V1.find(
            ({ id }) => id === manualId,
          );
          const learned = manuals.learned.find(
            (entry) => entry.manualId === manualId,
          );
          return definition && learned
            ? [{ manualId, slot, name: definition.name, level: learned.level }]
            : [];
        }),
      equippedEquipment: DAO_EQUIPMENT_SLOTS.flatMap((slot) => {
        const item = equipped[slot];
        if (!item) return [];
        const instanceData = InventoryEquipmentSchema.parse(item);
        return [
          {
            id: instanceData.id,
            definitionId: 'equipment.v6',
            name: instanceData.name,
            quantity: 1,
            instanceData,
          },
        ];
      }),
    };
  }

  async card(id: string, actor: ActiveCultivatorRef) {
    const data = await this.database.transaction(
      async (tx) => this.build(await this.read(id, tx), tx, actor.userId),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return { success: true as const, data };
  }

  async settings(actor: ActiveCultivatorRef) {
    await this.syncAchievements(actor);
    const data = await this.database.transaction(
      async (tx): Promise<CharacterCardSettingsView> => {
        const row = await this.read(actor.cultivatorId, tx, actor.userId);
        const achievements = await readAchievementCatalogue(
          tx,
          actor.cultivatorId,
        );
        const card = await this.build(row, tx, actor.userId, achievements);
        const selected = selectionOf(row.gameSettings);
        return {
          settings: {
            ...selected,
            title: row.title,
            equipmentIds: card.equipment.map((item) => item.id),
            beastIds: card.beasts.map((beast) => beast.id),
            achievementIds: card.achievements.map(
              (achievement) => achievement.id,
            ),
          },
          card,
          achievements,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return { success: true as const, data };
  }

  async save(actor: ActiveCultivatorRef, input: CharacterCardSettings) {
    await this.syncAchievements(actor);
    return toPlayerStateMutationResponse(
      await playerCommandExecutor.execute({
        userId: actor.userId,
        cultivatorId: actor.cultivatorId,
        coordination: { mode: 'database-only' },
        source: 'profile_card',
        command: async (tx) => {
          const row = await this.read(actor.cultivatorId, tx, actor.userId);
          if (selectionOf(row.gameSettings).revision !== input.revision)
            throw new HttpException(
              { error: '名片已更新，请重新载入后再保存' },
              409,
            );
          const equipment = await this.equipment(
            row.id,
            tx,
            input.equipmentIds,
          );
          const beasts = await this.beasts(row.id, tx, input.beastIds);
          const achievements = await readAchievementCatalogue(
            tx,
            actor.cultivatorId,
          );
          if (
            equipment.length !== input.equipmentIds.length ||
            beasts.length !== input.beastIds.length
          )
            throw new HttpException(
              { error: '只能展示自己当前持有的道装与灵兽，请重新选择' },
              400,
            );
          if (
            input.achievementIds.some(
              (id) =>
                !achievements.some(
                  (achievement) =>
                    achievement.id === id && achievement.unlocked,
                ),
            )
          )
            throw new HttpException(
              { error: '只能展示已解锁的成就，请重新选择' },
              400,
            );
          const profileCard: CharacterCardSelection = {
            equipmentIds: input.equipmentIds,
            beastIds: input.beastIds,
            achievementIds: input.achievementIds,
            revision: input.revision + 1,
          };
          await tx
            .update(cultivators)
            .set({
              title: input.title,
              gameSettings: {
                ...(row.gameSettings as Record<string, unknown>),
                profileCard,
              },
            })
            .where(
              and(
                eq(cultivators.id, row.id),
                eq(cultivators.userId, actor.userId),
                eq(cultivators.status, 'active'),
              ),
            );
          return {
            result: { ...profileCard, title: input.title },
            resourceChanges: [
              {
                resourceTopic: 'player.profile',
                eventType: 'profile.card.changed',
                operation: 'merge',
                payload: { cultivator: { title: input.title } },
              },
            ],
          };
        },
      }),
    );
  }

  private async syncAchievements(actor: ActiveCultivatorRef) {
    await this.database.transaction(async (tx) => {
      await lockSocialAccounts(tx, [actor.userId]);
      await assertSocialAccountsAvailable(tx, [actor.userId]);
      await this.read(actor.cultivatorId, tx, actor.userId);
      const changes = await syncAchievements(tx, actor.cultivatorId);
      if (changes.progressChanged || changes.unlockedIds.length)
        await enqueueSocialNotification(tx, actor.userId, {
          cultivatorId: actor.cultivatorId,
          kind: 'achievements',
        });
    });
  }
}
