import type {
  BattleState,
  CombatV6CommandOptions,
  Command,
  Unit,
} from '@daoyou/combat-core/types';
import type {
  CompiledEnemy,
  EnemyPlan,
} from '@daoyou/game-domain/combat/enemies';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';

export const INVASION_TAIQING_SKILL_ID = 'invasion.taiqing';

type InvasionEnemy = {
  unit: Unit;
  plan: EnemyPlan;
  source?: CompiledEnemy['source'];
};

const isLeader = ({ source }: InvasionEnemy) =>
  source?.kind === 'template' && source.rank === 'leader';

export function chooseInvasionEnemyCommands(
  state: BattleState,
  enemies: readonly InvasionEnemy[],
  queryCommands: (unitId: string) => CombatV6CommandOptions,
): Array<{ unitId: string; command: Command }> {
  const ordered = enemies.toSorted(
    (a, b) =>
      Number(isLeader(b)) - Number(isLeader(a)) || a.unit.slot - b.unit.slot,
  );
  let cleanseScheduled = false;
  return ordered.flatMap(({ unit, plan, source }) => {
    const options = queryCommands(unit.id);
    const mayCleanse =
      !cleanseScheduled &&
      source?.kind === 'template' &&
      (source.rank === 'leader' || source.rank === 'elite');
    const skills = options.skills.filter(
      (skill) =>
        skill.skillId !== INVASION_TAIQING_SKILL_ID ||
        (mayCleanse && skill.canExecuteNow),
    );
    const command = chooseEnemyCommand(state, unit, plan, {
      ...options,
      skills,
    });
    if (!command) return [];
    if (
      command.type === 'skill' &&
      command.skillId === INVASION_TAIQING_SKILL_ID
    )
      cleanseScheduled = true;
    return [{ unitId: unit.id, command }];
  });
}
