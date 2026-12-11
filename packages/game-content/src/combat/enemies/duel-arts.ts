import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import type { EnemyPack } from '@daoyou/game-domain/combat/enemies';

import { loadEnemyCatalog } from './catalog.js';

const poised = 'duel.poised';
const opening = 'duel.opening';
const foe = { side: 'enemy' } as const;
const self = { side: 'self' } as const;

const skills: SkillDef[] = [
  {
    id: poised,
    name: '沉身蓄劲',
    tags: ['support'],
    targeting: self,
    description: '聚力准备下一击。可驱散蓄劲，或在下一回合防御。',
    effects: [
      { type: 'applyStatus', statusId: poised, duration: 2, self: true },
    ],
  },
  {
    id: 'duel.crush',
    name: '破势一击',
    tags: ['physical'],
    targeting: foe,
    description: '蓄劲后单体重击，出手后自身露出破绽。',
    effects: [
      {
        type: 'strike', kind: 'physical',
        coeff: 1.55,
        when: { requireStatusIds: [poised] },
      },
      {
        type: 'applyStatus',
        statusId: opening,
        duration: 2,
        self: true,
        when: { requireStatusIds: [poised] },
      },
      { type: 'removeStatus', statusIds: [poised], targeting: self },
    ],
  },
  {
    id: 'duel.bolt',
    name: '点灵诀',
    tags: ['spell'],
    costMp: 8,
    targeting: foe,
    effects: [{ type: 'strike', kind: 'spell', coeff: 0.85, power: 'level * 0.3' }],
  },
  {
    id: 'duel.screen',
    name: '掩阵诀',
    tags: ['support'],
    costMp: 12,
    targeting: { side: 'ally' },
    effects: [{ type: 'applyStatus', statusId: 'duel.screen', duration: 2 }],
  },
];

const statuses: StatusDef[] = [
  {
    id: poised,
    kind: poised,
    name: '蓄劲',
    description:
      '下一回合施展破势一击，对单个敌人造成重击。可驱散蓄劲，或提前防御。',
    category: 'buff',
    dispellable: true,
  },
  {
    id: opening,
    kind: opening,
    name: '收势破绽',
    description: '受到的物理与法术伤害提高 20%。',
    category: 'debuff',
    damageTakenPhysical: 1.2,
    damageTakenSpell: 1.2,
  },
  {
    id: 'duel.screen',
    kind: 'duel.screen',
    name: '掩阵',
    description: '受到的物理与法术伤害降低 18%。',
    category: 'buff',
    dispelClass: 'numeric-buff',
    damageTakenPhysical: 0.82,
    damageTakenSpell: 0.82,
  },
];

export const DUEL_DEFINITIONS = { skills, statuses };

export const DUEL_KITS: EnemyPack['kits'] = [
  {
    id: 'windup',
    hint: '沉身蓄劲后将单体重击。可驱散蓄劲、防御重击，或趁其收势反攻。',
    actions: [
      { priority: 90, skill: 'duel.crush', selfHas: poised, target: foe },
      {
        priority: 80,
        skill: poised,
        round: { every: 4, offset: 1 },
        target: self,
      },
    ],
  },
  {
    id: 'measured-bolt',
    hint: '偶数回合可用点灵诀攻击。',
    actions: [
      {
        priority: 30,
        skill: 'duel.bolt',
        round: { every: 2, offset: 0 },
        target: foe,
      },
    ],
  },
  {
    id: 'screen-partner',
    hint: '每三回合为受伤同伴掩阵。可驱散护持或先击破施术者。',
    actions: [
      {
        priority: 70,
        skill: 'duel.screen',
        round: { every: 3, offset: 0 },
        target: {
          side: 'ally',
          excludeSelf: true,
          injured: true,
          order: 'lowest-hp',
          withoutStatus: 'duel.screen',
        },
      },
    ],
  },
  {
    id: 'set-shield',
    hint: '从首回合起每三回合举盾一次，可趁机整备。',
    actions: [
      {
        priority: 45,
        defend: true,
        round: { every: 3, offset: 1 },
        target: self,
      },
    ],
  },
];

export const DUEL_ARTS = loadEnemyCatalog(
  {
    formatVersion: 1,
    revision: 'duel-arts-v1',
    templates: [],
    kits: DUEL_KITS,
  },
  DUEL_DEFINITIONS,
  '单人试招',
);
