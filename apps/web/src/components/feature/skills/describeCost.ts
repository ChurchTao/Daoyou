import type { SkillDef } from '@daoyou/combat-core/types';

export function describeCost(
  cost: SkillDef['costMp'],
  unit: '法力' | '气血',
): string | null {
  if (typeof cost === 'number') return cost > 0 ? `${cost} ${unit}` : null;
  if (!cost) return null;
  const perTarget = /^(\d+)\s*\*\s*targets$/.exec(cost.trim());
  if (perTarget) return `每个目标 ${perTarget[1]} ${unit}`;
  if (unit === '气血' && cost === 'floor(maxHp * 0.12)')
    return '气血上限的 12%';
  if (unit === '气血' && cost.replace(/\s/g, '') === 'floor(maxHp*0.2)')
    return '最大气血的20%（向下取整）';
  return `变动${unit}（以施放时为准）`;
}
