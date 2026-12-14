import type {
  BattleState,
  CombatV6CommandOptions,
  Command,
  Unit,
} from '@daoyou/combat-core/types';
import { statusesOf, effectiveSpeed, isStanding } from '@daoyou/combat-core/units';
import type {
  EnemyAction,
  EnemyPlan,
} from '@daoyou/game-domain/combat/enemies';

const hasStatus = (unit: Unit, id: string) =>
  statusesOf(unit).some((status) => status.id === id);
const hpRatio = (unit: Unit) => unit.attrs.hp / unit.attrs.maxHp;

function targetsFor(
  state: BattleState,
  unit: Unit,
  selector: EnemyAction['target'],
  legalIds: readonly string[],
  bindings: EnemyPlan['bindings'],
): Unit[] {
  const legal = new Set(legalIds);
  const eligible = state.units.filter(
    (target) =>
      legal.has(target.id) &&
      isStanding(target) &&
      (!selector.excludeSelf || target.id !== unit.id) &&
      (selector.side === 'self'
        ? target.id === unit.id
        : (selector.side === 'ally') === (target.side === unit.side)) &&
      (!selector.binding || target.id === bindings[selector.binding]),
  );
  eligible.sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1),
  );
  if (selector.preferKind && selector.onlyPreferredWhenPresent) {
    const preferred = eligible.filter(
      ({ kind }) => kind === selector.preferKind,
    );
    if (preferred.length) eligible.splice(0, eligible.length, ...preferred);
  }
  if (selector.order === 'rotate' && eligible.length) {
    // Rotate before filtering status conditions so applying a status does not alter anyone else's turn order.
    const offset = (state.round + unit.slot - 1) % eligible.length;
    eligible.push(...eligible.splice(0, offset));
  } else if (selector.order === 'lowest-hp') {
    eligible.sort((a, b) => hpRatio(a) - hpRatio(b));
  } else if (selector.order === 'highest-attack') {
    const attack = (target: Unit) =>
      Math.max(target.attrs.physicalAtk, target.attrs.magicAtk);
    eligible.sort((a, b) => attack(b) - attack(a));
  } else if (selector.order === 'highest-speed') {
    eligible.sort((a, b) => effectiveSpeed(b) - effectiveSpeed(a));
  } else if (selector.order === 'highest-mp') {
    eligible.sort((a, b) => b.attrs.mp - a.attrs.mp);
  }
  if (selector.preferKind) {
    eligible.sort(
      (a, b) =>
        Number(b.kind === selector.preferKind) -
        Number(a.kind === selector.preferKind),
    );
  }
  return eligible.filter(
    (target) =>
      (!selector.injured || target.attrs.hp < target.attrs.maxHp) &&
      (selector.hpAtMost === undefined ||
        hpRatio(target) <= selector.hpAtMost) &&
      (!selector.anyStatus?.length ||
        selector.anyStatus.some((id) => hasStatus(target, id))) &&
      (!selector.withoutStatus || !hasStatus(target, selector.withoutStatus)),
  );
}

export function chooseEnemyCommand(
  state: BattleState,
  unit: Unit,
  plan: EnemyPlan,
  options: CombatV6CommandOptions,
): Command | undefined {
  if (!options.canSubmit) return undefined;
  for (const action of plan.actions) {
    if (
      (action.fromRound !== undefined && state.round < action.fromRound) ||
      (action.selfHpAtMost !== undefined &&
        hpRatio(unit) > action.selfHpAtMost) ||
      (action.selfHas && !hasStatus(unit, action.selfHas)) ||
      (action.selfLacks && hasStatus(unit, action.selfLacks))
    )
      continue;
    if (action.round) {
      const tick = state.round + (action.round.includeSlot ? unit.slot : 0);
      const matches = tick % action.round.every === action.round.offset;
      if (matches === (action.round.except ?? false)) continue;
    }
    if (action.defend) {
      if (options.canDefend) return { type: 'defend' };
      continue;
    }
    const skill = action.skill
      ? options.skills.find(({ skillId }) => skillId === action.skill)
      : undefined;
    if (
      action.skill &&
      (!skill?.canPreselect ||
        unit.attrs.mp < skill.costs.mp ||
        (action.maxUses !== undefined &&
          (unit.skillUses?.[action.skill] ?? 0) >= action.maxUses))
    )
      continue;
    const targets = targetsFor(
      state,
      unit,
      action.target,
      skill?.selectableTargetIds ?? options.attackTargetIds,
      plan.bindings,
    );
    const limit = skill?.targetCount ?? 1;
    const count = action.target.count === 'skill' ? limit : Math.min(action.target.count ?? 1, limit);
    if (
      count < (action.target.min ?? 1) ||
      targets.length < (action.target.min ?? 1)
    )
      continue;
    if (skill)
      return {
        type: 'skill',
        skillId: skill.skillId,
        targets: targets.slice(0, count).map(({ id }) => id),
      };
    return { type: 'attack', target: targets[0].id };
  }

  const [target] = targetsFor(
    state,
    unit,
    { side: 'enemy', order: 'rotate' },
    options.attackTargetIds,
    plan.bindings,
  );
  if (target) return { type: 'attack', target: target.id };
  if (options.canDefend) return { type: 'defend' };
}
