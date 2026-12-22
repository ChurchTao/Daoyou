import type { BattleState, CombatV6CommandOptions, Command } from '@daoyou/combat-core/types';
import { canCollectCommand } from '@daoyou/combat-core/units';

export function controlledUnits(state: BattleState, ownerId: string) {
  return state.units
    .filter(
      (unit) =>
        (unit.id === ownerId ||
          (unit.kind === 'pet' && unit.ownerId === ownerId)) &&
        canCollectCommand(unit, true),
    )
    .sort((a, b) => Number(b.id === ownerId) - Number(a.id === ownerId));
}

export function validateCommandGroup(
  state: BattleState,
  ownerId: string,
  entries: Array<{ unitId: string; command: Command }>,
  required: 'all' | 'standing' = 'all',
) {
  const units = controlledUnits(state, ownerId);
  const submitted = new Set(entries.map((e) => e.unitId));
  if (
    submitted.size !== entries.length ||
    units.some((u) => (required === 'all' || canCollectCommand(u)) && !submitted.has(u.id)) ||
    entries.some((e) => !units.some((u) => u.id === e.unitId))
  )
    throw new Error('请提交人物与当前召唤兽的完整指令');
}

export function validatePetCommand(
  options: CombatV6CommandOptions,
  command: Command,
) {
  if (
    command.type === 'summon' &&
    !options.summonablePets?.some((p) => p.id === command.petId)
  )
    throw new Error('当前不能召唤该灵兽');
  if (command.type === 'recall' && !options.canRecall)
    throw new Error('当前不能召回灵兽');
}
