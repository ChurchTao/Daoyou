import type {
  ForgeRequest,
} from '@daoyou/contracts/forging';
import { AiService } from '@nestjs/ai';
import { Inject, Injectable } from '@nestjs/common';
import {
  forgeEquipment,
  readForge,
} from '@server/forging/application/ForgingService.js';
import type { ActiveCultivatorRef } from '@server/lib/auth/types.js';

@Injectable()
export class ForgingService {
  constructor(@Inject(AiService) private readonly ai: AiService) {}
  async read(owner: string) {
    return { success: true, data: await readForge(owner) };
  }

  async forge(actor: ActiveCultivatorRef, input: ForgeRequest) {
    return {
      success: true,
      ...(await forgeEquipment(
        this.ai,
        actor.cultivatorId,
        input,
        actor.userId,
      )),
    };
  }
}
