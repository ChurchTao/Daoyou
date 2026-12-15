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
    // 三敌时仍可积势。更多目标时，普通鹏击不等待蓄羽叠满。
    return { ...strategy, rules: strategy.rules.map(rule => {
      if (rule.action.type !== 'skill' || rule.action.skillId !== 'xiaoyue.skill.eagle_strike' ||
          rule.conditions.some(c => c.type === 'selfStatus' && c.kind === 'xiaoyue.status.gather')) return rule;
      return { ...rule, conditions: rule.conditions.map(c =>
        c.type === 'enemyCountAtLeast' ? { ...c, count: 4 } : c) };
    }) };
  }
  return strategy;
}
