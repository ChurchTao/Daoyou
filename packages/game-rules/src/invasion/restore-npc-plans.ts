import type { LineupUnit } from '@daoyou/combat-core/types';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { invasionFormation, invasionWeek } from './calendar.js';
import { compileInvasionEncounter } from './encounter.js';

// A battle created before NPC plans were stored already owns the old skill definitions.
const legacyIds = new Map(
  Object.entries({
    'enemy.cleave': 'invasion.v2.cleave',
    'enemy.volley': 'invasion.v2.volley',
    'enemy.seal': 'invasion.v2.seal',
    'enemy.triple-seal': 'invasion.v2.triple-seal',
    'enemy.restoration': 'invasion.v2.heal',
    'enemy.damage-share': 'invasion.borrow',
    'enemy.damage-boost': 'invasion.v2.boost',
    'enemy.armor-break': 'invasion.armor',
    'enemy.slow-strike': 'invasion.slow',
    'enemy.charged-spell': 'invasion.rift',
    'enemy.charged-spell.ready': 'invasion.warning',
    'enemy.charged-spell.spent': 'invasion.unleashed',
    'enemy.charged-sweep': 'invasion.v2.sweep',
    'enemy.charged-sweep.ready': 'invasion.v2.sweep-warning',
    'enemy.charged-sweep.spent': 'invasion.unleashed',
  }),
);

export function restoreInvasionNpcPlans(
  wave: number,
  createdAt: number,
  units: readonly LineupUnit[],
) {
  const leader = units.find(({ side, slot }) => side === 1 && slot === 0);
  if (!leader?.level) throw new Error('古魔战局缺少主怪等级');
  const { week } = invasionWeek(createdAt);
  const { realm } = getLevelRealmStage(leader.level);
  const { plans } = compileInvasionEncounter(
    realm,
    wave,
    invasionFormation(week, wave),
    0,
    'invasion-enemies.v1',
  );
  const legacy = (id: string | undefined) =>
    id === undefined ? undefined : (legacyIds.get(id) ?? id);
  return Object.fromEntries(
    Object.entries(plans).map(([id, plan]) => [
      id,
      {
        ...plan,
        actions: plan.actions.map((action) => ({
          ...action,
          skill: legacy(action.skill),
          selfHas: legacy(action.selfHas),
          selfLacks: legacy(action.selfLacks),
          target: {
            ...action.target,
            anyStatus: action.target.anyStatus?.map(
              (status) => legacyIds.get(status) ?? status,
            ),
            withoutStatus: legacy(action.target.withoutStatus),
          },
        })),
      },
    ]),
  );
}
