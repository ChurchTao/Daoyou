import type { AutoMutation } from '@daoyou/contracts/combat/auto';
import { Injectable } from '@nestjs/common';
import {
  readCombatAutoStrategy,
  updateCombatAutoStrategy,
} from './application/CombatV6AutoStrategyService.js';
import { readAutoDecision } from './application/auto-decision.js';
@Injectable()
export class AutoStrategyService {
  async read(owner: string) {
    return { success: true, data: await readCombatAutoStrategy(owner) };
  }
  async decision(owner: string) {
    return { success: true, data: await readAutoDecision(owner) };
  }
  async update(owner: string, input: AutoMutation) {
    return {
      success: true,
      data: await updateCombatAutoStrategy(owner, input),
    };
  }
}
