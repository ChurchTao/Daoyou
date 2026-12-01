import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import type {
  BeastManagementView,
  BeastRecoveryRequest,
} from '@daoyou/contracts/beasts';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { beastRestCost } from '@daoyou/game-rules/beasts/growth';

export function quoteBeastRest(beasts: readonly SummonedBeast[]) {
  const needed = beasts
    .map((beast) => ({ beast, cost: beastRestCost(beast) }))
    .filter(({ cost }) => cost > 0);
  return {
    cost: needed.reduce((total, item) => total + item.cost, 0),
    beasts: needed.map(({ beast }) => ({
      beastId: beast.id,
      expectedRevision: beast.revision,
    })),
  };
}

export function restBeasts(input: BeastRecoveryRequest) {
  return combatV6Request<BeastManagementView>(
    '/api/combat-v6/beasts/rest',
    mutationBody(input),
  );
}
