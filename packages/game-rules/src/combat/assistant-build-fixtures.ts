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

const enemy = { relation: 'enemy', kind: 'any', life: 'standing' };
const ally = { ...enemy, relation: 'ally' };
const low = [{ key: 'hpRatio', direction: 'asc' }];
const hp = (value: number, op = 'lt') => ({
  type: 'hpRatio',
  test: { op, value },
});
function count(
  scope: typeof enemy,
  where: unknown[],
  value: number,
  op = 'gte',
) {
  return {
    all: [
      { type: 'units', scope, where, quantifier: { count: { op, value } } },
    ],
  };
}
function rule(
  id: string,
  scope = enemy,
  where: unknown[] = [],
  order = low,
  any?: unknown[],
) {
  return {
    id,
    enabled: true,
    action: { type: 'skill', skillId: `assistant.skill.${id}` },
    target: { scope, where, order },
    when: any ? { any } : { always: true },
  };
}
const builds = {
  physical: {
    passive: 'opening',
    rules: [
      rule('finish', enemy, [], low, [
        count(enemy, [hp(40)], 1),
        count(enemy, [], 1, 'eq'),
      ]),
      rule('cut'),
    ],
  },
  magical: {
    passive: 'thrift',
    rules: [rule('wave', enemy, [], low, [count(enemy, [], 2)]), rule('drop')],
  },
  healer: {
    passive: 'breathe',
    rules: [
      rule(
        'revive',
        { relation: 'ally', kind: 'player', life: 'downed' },
        [],
        [],
      ),
      rule('heal', ally, [hp(100)], low, [
        count(ally, [hp(60)], 1),
        count(ally, [hp(100)], 2),
      ]),
    ],
  },
  control: {
    passive: 'focus',
    rules: [
      rule('seal', enemy, [
        {
          type: 'status',
          status: { by: 'category', category: 'seal' },
          present: false,
        },
      ]),
      rule('spark'),
    ],
  },
  support: {
    passive: 'calm',
    rules: [
      rule(
        'break',
        enemy,
        [
          {
            type: 'status',
            status: { by: 'kind', kind: 'assistant_sunder' },
            present: false,
          },
        ],
        [{ key: 'hpRatio', direction: 'desc' }],
      ),
      rule('gust'),
    ],
  },
  defender: {
    passive: 'brace',
    rules: [
      rule('shield', { ...ally, relation: 'otherAlly' }, [
        hp(55, 'lte'),
        { type: 'barrier', test: { op: 'eq', value: 0 } },
      ]),
      rule('blunt'),
    ],
  },
};
export type Role = keyof typeof builds;
// 周免保底需要八个不同身份，末两人复用已有构筑。
const roles: Role[] = [...ASSISTANT_ROLES, 'physical', 'magical'];
const characters = roles.map((role, i) => {
  const { passive, rules } = builds[role];
  const personId = i < 6 ? role : `reserve${i}`;
  return {
    id: `assistant.${personId}`,
    personId,
    name: `试阵${i}`,
    role,
    profile: role,
    identity: '游修',
    status: 'active',
    price: 50,
    behavior: '试阵',
    rules,
    activeSkillIds: rules.map((r) => r.action.skillId),
    passiveSkillIds: [`assistant.passive.${passive}`],
  };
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
