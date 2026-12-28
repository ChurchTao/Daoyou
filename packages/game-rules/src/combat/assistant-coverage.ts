import { createBattle, effectTargetCount } from '@daoyou/combat-core';
import type { LineupUnit } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { LEVELS_PER_REALM_STAGE } from '@daoyou/game-domain/progression';
import type { assistantProjector } from './assistant-model.js';
import { observeAutoBattle } from './auto-observation.js';
import { selectedEffects } from './auto-v2-catalog.js';
import { chooseV2Command } from './auto-v2-command.js';
import { daoyouRulesetV6 } from './daoyou/index.js';

const needs = ['single', 'group', 'heal', 'revive'] as const;
type Ability = (typeof needs)[number];

/** 每份名册只计算一次。只预选首轮指令，不跑伤害模拟，不按职责推测能力。 */
export function assistantAbilities(
  project: ReturnType<typeof assistantProjector>,
  id: string,
) {
  const level = LEVELS_PER_REALM_STAGE;
  const { unit, statusDefs, strategy } = project(level, id);
  const skills = unit.skillOverrides!;
  const attrs = { ...unit.attrs, hp: 1000, maxHp: 1000 };
  const foe: LineupUnit = {
    id: 'foe',
    name: '敌手',
    side: 1,
    kind: 'npc',
    slot: 0,
    level,
    attrs,
  };
  return needs.filter((need) => {
    const ally: LineupUnit = {
      id: 'ally',
      name: '同伴',
      side: 0,
      kind: 'player',
      slot: 0,
      level,
      attrs: { ...attrs, hp: need === 'heal' ? 200 : 1000 },
    };
    const units = [ally, unit, foe];
    if (need === 'group') units.push({ ...foe, id: 'second', slot: 1 });
    const battle = createBattle({
      seed: 1,
      versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      units,
      skills,
      statusDefs,
      ruleset: daoyouRulesetV6,
    });
    const state = battle.state;
    if (need === 'revive') {
      const down = state.units.find((u) => u.id === 'ally')!;
      down.attrs.hp = 0;
      down.flags.downed = true;
    }
    const action = chooseV2Command(
      {
        state,
        mode: 'pve',
        skills,
        statusDefs,
        options: battle.queryCommands(id),
      },
      observeAutoBattle(state, id, statusDefs),
      strategy.plan!.character,
      [],
    );
    if (action?.type !== 'skill') return false;
    const skill = skills.find((s) => s.id === action.skillId)!;
    const target = skill.targeting;
    const effects = selectedEffects(skill).filter((e) => !e.when);
    if (need === 'heal' || need === 'revive')
      return (
        target.side === 'ally' &&
        action.targets.includes('ally') &&
        effects.some((e) => e.type === need)
      );
    if (target.side !== 'enemy' || !effects.some((e) => e.type === 'strike'))
      return false;
    const source = state.units.find((u) => u.id === id)!;
    const count = effectTargetCount(target, {
      source,
      skillLevel: level,
      targets: action.targets.length,
    });
    return need === 'group'
      ? target.mode === 'fill' && count >= 2
      : count === 1 && target.mode !== 'all';
  });
}

export function coversAssistantNeeds(
  abilities: ReadonlyMap<string, readonly Ability[]>,
  pool: readonly { id: string }[],
) {
  return needs.every((need) =>
    pool.some((c) => abilities.get(c.id)?.includes(need)),
  );
}
