import {
  HUNT_ACTIONS,
  HUNT_SKILLS,
  HUNT_STATUSES,
  formations,
  HUNT_ENEMY_COUNT,
  HUNT_BOSSES,
} from '@daoyou/game-content/hunts';
import type { HuntEvent } from '@daoyou/game-domain/hunts';


import type { EnemyPlan } from '@daoyou/game-domain/combat/enemies';
import {
  assembleEnemies,
  compileEnemyPreset,
} from '../combat/enemies/generator.js';

import { huntEnemyAttrs } from './balance.js';

export function compileHuntEncounter(event: HuntEvent, players: number) {
  if (!Number.isInteger(players) || players < 2 || players > 4)
    throw new Error('讨伐需要2～4人');
  const formation = formations[event.bossId];
  return assembleEnemies(
    Array.from({ length: HUNT_ENEMY_COUNT }, (_, slot) => {
      const role = slot === 0 ? 'boss' : slot === 1 ? 'elite' : 'normal';
      const attrs = huntEnemyAttrs(event.level, role, players);
      if (role === 'boss') {
        for (const stat of [
          'maxHp',
          'physicalDef',
          'magicDef',
          'speed',
        ] as const) {
          attrs[stat] = Math.round(
            attrs[stat] * (formation.bossScale?.[stat] ?? 1),
          );
        }
        if (formation.dodgeAboveHitPerLevel !== undefined)
          attrs.dodge =
            attrs.hit + event.level * formation.dodgeAboveHitPerLevel;
        attrs.hp = attrs.maxHp;
      }
      const unitId = `hunt.enemy.${slot}`;
      const actionSet =
        slot === 0
          ? (formation.bossActions ?? 'strike')
          : slot === 1
            ? (formation.eliteActions ?? 'strike')
            : slot < 6
              ? 'minionStrike'
              : 'minionBolt';
      const actions: EnemyPlan['actions'] = HUNT_ACTIONS[actionSet];
      const bindings: Record<string, string> = {};
      for (const { target } of actions) {
        if (target.binding === 'boss') bindings.boss = 'hunt.enemy.0';
        if (target.binding === 'mate') bindings.mate = `hunt.enemy.${1 - slot}`;
      }
      const plan: EnemyPlan = { version: 1, actions, bindings };
      const enabled = new Set(plan.actions.map(({ skill }) => skill));
      return compileEnemyPreset({
        unitId,
        plan,
        portrait: huntEnemyIcon(event.bossId, slot),
        source: {
          kind: 'character',
          id: unitId,
          presetId: event.bossId,
          revision: 'hunt-v2',
        },
        name:
          slot === 0
            ? HUNT_BOSSES[event.bossId].name
            : slot === 1
              ? formation.elite
              : `${formation.minions[slot >= 6 ? 1 : 0]}·${slot - 1}`,
        side: 1 as const,
        slot,
        level: event.level,
        attrs,
        skills: HUNT_SKILLS.filter(({ id }) => enabled.has(id)),
        statusDefs: HUNT_STATUSES,
        facts: { tags: [`hunt.${role}`] },
      });
    }),
  );
}

function huntEnemyIcon(bossId: HuntEvent['bossId'], slot: number) {
  const icons = formations[bossId].icons;
  if (slot === 0 || !icons) return HUNT_BOSSES[bossId].icon;
  return slot === 1 ? icons.elite : icons.minions[slot >= 6 ? 1 : 0];
}
