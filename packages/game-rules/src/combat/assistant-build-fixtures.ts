import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import type { EnemyBattleInput } from '@daoyou/game-domain/combat';
import {
  assistantProjector,
  compileAssistantModel,
} from './assistant-model.js';
import { assembleAssistants } from './assistants.js';
import { DUNGEON_VERSIONS, DungeonHost } from './dungeon/host.js';
const library = {
  formatVersion: 1,
  skills: ASSISTANT_PACK.skills,
  statuses: ASSISTANT_PACK.statuses,
};

type Role = (typeof ASSISTANT_ROLES)[number];
const samples = {
  physical: 'sumuzhe',
  magical: 'huolinger',
  healer: 'yaoshi',
  control: 'sipopo',
  support: 'dayan',
  defender: 'maye',
};
// 试阵沿用正式神通与策略，末两席复用构筑以验证定义去重。
const roles: Role[] = [...ASSISTANT_ROLES, 'physical', 'magical'];
const characters = roles.map((role, i) => {
  const sample = ASSISTANT_PACK.characters.find(
    (c) => c.personId === samples[role],
  )!;
  const personId = i < 6 ? role : `reserve${i}`;
  return { ...sample, id: `assistant.${personId}`, personId };
});
export const roster = {
  formatVersion: 2,
  revision: 'trial',
  weekly: { size: 8, pinned: [], fallback: characters.map((c) => c.id) },
  characters,
};
export const project = assistantProjector(
  compileAssistantModel(roster, library),
);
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
  return assembleAssistants(
    input,
    roles.map((r) => (r ? `assistant.${r}` : null)),
    project,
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
    ?.commands.find((c) => c.unitId === `assistant.${role}`)?.command;
}
