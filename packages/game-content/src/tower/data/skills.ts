// Authored V6 skills and statuses. No tower-specific engine execution lives here.
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import mechanics from './mechanics.json' with { type: 'json' };
export const TOWER_STATUS_DEFS: StatusDef[] = [
  {
    id: 'tower.mirror-anchor',
    name: '镜阵核心',
    description: `可受到镜侍护持；每层镜侍护主使受到的伤害降低 ${Math.round(mechanics.guardReduction * 100)}%，最多 ${mechanics.guardStacks} 层。`,
    kind: 'tower.mirror-anchor',
    untilBattleEnd: true,
    dispellable: false,
    extendable: false,
  },
  {
    id: 'tower.mirror-cover',
    name: '镜侍护主',
    kind: 'tower.mirror-cover',
    description: `每层使受到的伤害降低 ${Math.round(mechanics.guardReduction * 100)}%，最多 ${mechanics.guardStacks} 层。镜侍在场时每回合重新施加，不可驱散。`,
    category: 'buff',
    maxStacks: mechanics.guardStacks,
    expireSameRound: true,
    dispellable: false,
    extendable: false,
  },
  {
    id: 'tower.fury',
    name: '碎梦',
    kind: 'tower.fury',
    description: `造成的物理与法术伤害提高 ${Math.round((mechanics.furyFactor - 1) * 100)}%，持续至战斗结束。`,
    category: 'buff',
    untilBattleEnd: true,
    damageDealtPhysical: mechanics.furyFactor,
    damageDealtSpell: mechanics.furyFactor,
  },
  {
    id: 'tower.exposed',
    name: '破绽',
    description: `受到的物理与法术伤害提高 ${Math.round((mechanics.exposedFactor - 1) * 100)}%。`,
    kind: 'tower.exposed',
    category: 'debuff',
    damageTakenPhysical: mechanics.exposedFactor,
    damageTakenSpell: mechanics.exposedFactor,
  },
  {
    id: 'tower.bound',
    name: '缚梦',
    kind: 'tower.bound',
    description: '无法普通攻击或施展神通。',
    category: 'control',
    sealScope: 'attackAndSkills',
  },
];
export const TOWER_SKILLS: SkillDef[] = [
  {
    id: 'tower.mirror-master',
    name: '镜阵',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    innate: {
      entryStatus: {
        statusId: 'tower.mirror-anchor',
        minDuration: 1,
        maxDuration: 1,
      },
    },
    hooks: [
      {
        on: 'onHitCalc',
        targetIsSelf: true,
        when: { targetStatusStack: { statusId: 'tower.mirror-cover', min: 1 } },
        effects: [
          {
            type: 'modifyStrike',
            factor: `1 - ${mechanics.guardReduction} * targetStatusStacks`,
          },
        ],
      },
    ],
  },
  {
    id: 'tower.mirror-guard',
    name: '镜侍护主',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    hooks: [
      {
        on: 'onRoundStart',
        when: { sourceStanding: true },
        targeting: {
          side: 'ally',
          mode: 'all',
          count: 1,
          requireStatusIds: ['tower.mirror-anchor'],
        },
        effects: [
          {
            type: 'applyStatus',
            statusId: 'tower.mirror-cover',
            duration: 1,
          },
        ],
      },
    ],
  },
  {
    id: 'tower.support-strike',
    name: '幻影轻击',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'physical', coeff: 1, resultFactors: [0.25] }],
  },
  {
    id: 'tower.last-stand',
    name: '碎梦',
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    hooks: [
      {
        on: 'onRoundStart',
        aim: 'self',
        when: {
          sourceHpRatioBelow: mechanics.furyThreshold,
          sourceStanding: true,
          oncePerBattle: true,
        },
        effects: [
          {
            type: 'applyStatus',
            statusId: 'tower.fury',
            duration: 1,
            self: true,
          },
        ],
      },
    ],
  },
  {
    id: 'tower.strike',
    name: '裂影斩',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'physical', coeff: 1.15 }],
  },
  {
    id: 'tower.double',
    name: '叠浪双斩',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'physical', hits: 2, coeff: 0.72 }],
  },
  {
    id: 'tower.charge',
    name: '蓄势',
    tags: ['support'],
    targeting: { side: 'self' },
    effects: [
      { type: 'emitMechanic', mechanicId: 'tower.charge', name: '蓄势' },
    ],
  },
  {
    id: 'tower.heavy',
    name: '负碑重击',
    tags: ['physical'],
    targeting: { side: 'enemy', count: 1 },
    effects: [
      { type: 'strike', kind: 'physical', coeff: 5 },
      {
        type: 'applyStatus',
        statusId: 'tower.exposed',
        duration: 1,
        self: true,
      },
    ],
  },
  {
    id: 'tower.bolt',
    name: '碎镜灵光',
    tags: ['spell'],
    costMp: 8,
    targeting: { side: 'enemy', count: 1 },
    effects: [{ type: 'strike', kind: 'spell', coeff: 1, power: 30 }],
  },
  {
    id: 'tower.wave',
    name: '照影潮',
    tags: ['spell'],
    costMp: 18,
    targeting: { side: 'enemy', mode: 'fill', count: 2 },
    effects: [
      { type: 'strike', kind: 'spell', coeff: 0.7, power: 780 },
      {
        type: 'applyStatus',
        statusId: 'tower.exposed',
        duration: 1,
        self: true,
      },
    ],
  },
  {
    id: 'tower.seal',
    name: '缚梦咒',
    tags: ['spell', 'seal'],
    costMp: 15,
    sealBase: 55,
    targeting: { side: 'enemy', count: 1 },
    effects: [
      {
        type: 'applyStatus',
        statusId: 'tower.bound',
        duration: mechanics.sealDuration,
        hit: 'seal',
      },
    ],
  },
  {
    id: 'tower.heal',
    name: '续灯',
    tags: ['spell', 'support'],
    costMp: mechanics.healCost,
    targeting: { side: 'ally', mode: 'lowestHp', count: 1 },
    effects: [
      {
        type: 'heal',
        power: `source.maxHp * ${mechanics.healRatio}`,
        fixedBase: true,
      },
    ],
  },
];
