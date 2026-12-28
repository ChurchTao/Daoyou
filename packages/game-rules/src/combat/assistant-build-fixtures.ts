import type { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import { withAssistants } from './assistants.js';
import { DUNGEON_VERSIONS, DungeonHost } from './dungeon/host.js';
type Role = (typeof ASSISTANT_ROLES)[number];
export const samples: Record<Role, string> = {
  physical: 'assistant.sumuzhe',
  magical: 'assistant.huolinger',
  healer: 'assistant.yaoshi',
  control: 'assistant.sipopo',
  support: 'assistant.dayan',
  defender: 'assistant.maye',
};
export function trial(roles: (Role | null)[], enemies = 1, level = 15) {
  const attrs = {
    hp: 1000,
    maxHp: 1000,
    mp: 500,
    maxMp: 500,
    physicalAtk: 110,
    physicalDef: 50,
    magicAtk: 110,
    magicDef: 50,
    speed: 10,
  };
  const input: EnemyBattleInput = {
    versions: { ...DUNGEON_VERSIONS },
    seed: 17,
    units: [
      {
        id: 'leader',
        name: '领队',
        kind: 'player',
        side: 0,
        slot: 0,
        level,
        attrs: { ...attrs },
      },
    ],
    enemyPlans: {},
    enemySources: {},
  };
  for (let slot = 0; slot < enemies; slot++) {
    const id = `foe${slot}`;
    input.units.push({
      id,
      name: '试阵敌',
      kind: 'npc',
      side: 1,
      slot,
      level,
      attrs: { ...attrs },
    });
    input.enemyPlans[id] = {
      version: 1,
      bindings: {},
      actions: [{ priority: 1, defend: true, target: { side: 'self' } }],
    };
  }
  return withAssistants(
    input,
    roles.map((r) => (r ? samples[r] : null)),
  );
}
export function hostFor(input: EnemyBattleInput) {
  return new DungeonHost({
    version: 'dungeon-v6-v2',
    playerId: 'leader',
    input,
  });
}
export function round(host: DungeonHost) {
  host.submit('leader', { type: 'defend' });
  return host.resolveRound();
}
export function command(host: DungeonHost, role: Role) {
  return host
    .trace()
    .rounds.at(-1)
    ?.commands.find((c) => c.unitId === samples[role])?.command;
}
