import { z } from 'zod';
import { AutoStrategySchema, type AutoStrategy } from '@daoyou/game-domain/combat/auto';
import defaults from './auto-defaults.json' with { type: 'json' };


const DefaultStrategiesSchema = z.strictObject({
  version: z.literal(1),
  paths: z.record(z.string(), AutoStrategySchema),
});


export const DEFAULT_AUTO_STRATEGIES =
  DefaultStrategiesSchema.parse(defaults).paths;



export function defaultAutoStrategy(
  pathId: string | undefined,
  xiaoyueGatherActive = false,
): AutoStrategy | undefined {
  const strategy = pathId ? DEFAULT_AUTO_STRATEGIES[pathId] : undefined;
  if (strategy && pathId === 'xiaoyue.path.bond' && xiaoyueGatherActive) {
    return { ...strategy, rules: strategy.rules.filter(rule =>
      rule.action.type !== 'skill' || rule.action.skillId !== 'xiaoyue.skill.eagle_strike' ||
      rule.conditions.some(condition => condition.type === 'selfStatus' && condition.kind === 'xiaoyue.status.gather')) };
  }
  return strategy;
}
