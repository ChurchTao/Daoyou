import type {
  AttributeAllocateCommand,
  AttributeAllocationRequest,
  AttributePlanActivateRequest,
  AttributePlanBasis,
  AttributePlanCreateRequest,
  AttributePreviewData,
} from '@daoyou/contracts/character/attributes';
import { CHARACTER_ATTRIBUTE_LABELS } from '@daoyou/game-domain/character';
import { projectCharacterDisplay } from '@daoyou/game-rules/character/display';
import { LATE_QI_REDEEM_DENIED } from '@daoyou/game-rules/progression/realm-access';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@server/database/database.service.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';
import type { DbClient } from '@server/lib/drizzle/db.js';
import {
  isValidRedeemCodeFormat,
  normalizeRedeemCode,
} from '@server/lib/redeem/code.js';
import { loadPlayerRetreatFacts } from '@server/cultivator/application/readers/CultivatorConditionFactsReader.js';
import {
  allocateCultivatorAttributes,
  reincarnateActiveCultivator,
  resetCultivatorAttributes,
  updateCultivatorTitle,
} from '@server/cultivator/application/CultivatorProfileApplicationService.js';
import { QiService } from '@server/cultivator/application/QiService.js';
import { claimRedeemCode } from '@server/admin/application/RedeemCodeApplicationService.js';
import { assertLateQiRefining } from '@server/cultivator/application/lateQiAccess.js';
import { toPlayerStateMutationResponse } from '@server/player/application/state/ResourceMutationResponse.js';
import {
  activateAttributePlan,
  characterAttributeColumns,
  createAttributePlan,
  listAttributePlans,
  previewAttributePlan,
} from './application/AttributePlans.js';

function parsePositiveInt(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

@Injectable()
export class ProfileService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly database: DbClient) {}

  async reincarnate(actor: ActiveCultivatorRef) {
    return toPlayerStateMutationResponse(
      await reincarnateActiveCultivator({ actor }),
    );
  }

  async qiLogs(cultivatorId: string, page?: string, pageSize?: string) {
    return {
      success: true,
      data: await QiService.listLogs(cultivatorId, {
        page: parsePositiveInt(page, 1),
        pageSize: Math.min(100, parsePositiveInt(pageSize, 20)),
      }),
    };
  }

  async title(actor: ActiveCultivatorRef, title?: string | null) {
    return toPlayerStateMutationResponse(
      await updateCultivatorTitle({ ...actor, title: title || null }),
    );
  }

  async preview(actor: ActiveCultivatorRef, delta: AttributeAllocationRequest) {
    const data = await this.database.transaction(
      async (tx): Promise<AttributePreviewData> => {
        const facts = await loadPlayerRetreatFacts(
          actor.userId,
          actor.cultivatorId,
          tx,
        );
        if (!facts) throw new HttpException({ error: '角色不存在' }, 404);
        const keys = Object.keys(
          CHARACTER_ATTRIBUTE_LABELS,
        ) as (keyof typeof facts.attributes)[];
        const spent = keys.reduce((sum, key) => sum + delta[key], 0);
        if (spent > facts.unallocated_attribute_points)
          throw new HttpException({ error: '未分配属性点不足' }, 400);
        const attributes = { ...facts.attributes };
        for (const key of keys) attributes[key] += delta[key];
        return {
          current: facts.combatV6ResourceAuthority.attrs,
          preview: projectCharacterDisplay(
            { ...facts, attributes },
            facts.combatV6ResourceAuthority.build,
          ),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return { success: true, data };
  }

  async allocate(
    actor: ActiveCultivatorRef,
    input: AttributeAllocateCommand,
  ) {
    return toPlayerStateMutationResponse(
      await allocateCultivatorAttributes({
        actor,
        delta: characterAttributeColumns(input),
        attributeBasis: input.attributeBasis,
      }),
    );
  }

  async reset(actor: ActiveCultivatorRef, attributeBasis?: AttributePlanBasis) {
    return toPlayerStateMutationResponse(
      await resetCultivatorAttributes({ ...actor, attributeBasis }),
    );
  }

  async attributePlans(actor: ActiveCultivatorRef) {
    const data = await this.database.transaction(
      (tx) => listAttributePlans(actor, tx),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return { success: true, data };
  }

  async previewPlan(actor: ActiveCultivatorRef, slot: number) {
    const data = await this.database.transaction(
      (tx) => previewAttributePlan(actor, slot, tx),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return { success: true, data };
  }

  async createPlan(actor: ActiveCultivatorRef, input: AttributePlanCreateRequest) {
    return toPlayerStateMutationResponse(await createAttributePlan(actor, input));
  }

  async activatePlan(actor: ActiveCultivatorRef, input: AttributePlanActivateRequest) {
    return toPlayerStateMutationResponse(await activateAttributePlan(actor, input));
  }

  async redeem(actor: ActiveCultivatorRef, code: string) {
    const normalizedCode = normalizeRedeemCode(code);
    if (!isValidRedeemCodeFormat(normalizedCode))
      throw new HttpException(
        { error: '兑换码格式错误，仅支持 6-64 位大写字母数字' },
        400,
      );
    await assertLateQiRefining(
      actor.cultivatorId,
      LATE_QI_REDEEM_DENIED,
      this.database,
    );
    return toPlayerStateMutationResponse(
      await claimRedeemCode({ ...actor, code: normalizedCode }),
    );
  }
}
