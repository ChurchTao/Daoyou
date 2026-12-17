import type {
  AutoMutation,
  AutoShareRequest,
} from '@daoyou/contracts/combat/auto';
import { Injectable } from '@nestjs/common';
import {
  readCombatAutoStrategy,
  updateCombatAutoStrategy,
} from './application/CombatV6AutoStrategyService.js';
import { readAutoDecision } from './application/auto-decision.js';
import { shareAutoStrategy } from './application/auto-strategy-share.js';
@Injectable()
export class AutoStrategyService {
  async read(owner: string) {
    return { success: true, data: await readCombatAutoStrategy(owner) };
  }
  async decision(owner: string) {
    return { success: true, data: await readAutoDecision(owner) };
  }
  async share(owner: string, input: AutoShareRequest) {
    return { success: true, data: await shareAutoStrategy(owner, input) };
  }
  async update(owner: string, input: AutoMutation) {
    return {
      success: true,
      data: await updateCombatAutoStrategy(owner, input),
    };
  }
}
