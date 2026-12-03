import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import {
  INVASION_CARD_COPY,
  INVASION_CARDS,
  type InvasionCard,
} from '@daoyou/game-domain/invasion';

function openingStatus(
  statusId: string,
  duration = 999,
): Pick<SkillDef, 'hooks'> {
  return {
    hooks: [
      {
        on: 'onRoundStart',
        aim: 'self',
        when: { sourceStanding: true, oncePerBattle: true },
        effects: [{ type: 'applyStatus', statusId, duration, self: true }],
      },
    ],
  };
}

const cardEffects = {
  assault: openingStatus('invasion.card.assault'),
  guard: openingStatus('invasion.card.guard'),
  healing: openingStatus('invasion.card.healing'),
  focus: { innate: { mpCostFactor: 0.8 } },
  shield: {
    hooks: [
      {
        on: 'onRoundStart',
        aim: 'self',
        when: { sourceStanding: true, oncePerBattle: true },
        effects: [
          {
            type: 'applyBarrier',
            id: 'invasion.card.shield',
            kind: 'shield',
            name: '护心',
            power: 'maxHp * 0.18',
            duration: 3,
          },
        ],
      },
    ],
  },
  haste: openingStatus('invasion.card.haste', 3),
  clarity: openingStatus('invasion.card.clarity'),
  execution: {
    modifiers: [
      { when: { targetHpRatioBelow: 0.3 }, damageResultFactor: 1.25 },
    ],
  },
  lastStand: {
    modifiers: [
      { when: { expression: 'round >= 8' }, damageResultFactor: 1.3 },
    ],
  },
  beastFury: { modifiers: [{ ownedPetAura: true, damageResultFactor: 1.2 }] },
  beastWard: { modifiers: [{ ownedPetAura: true, damageTakenBonus: -0.2 }] },
} satisfies Record<
  InvasionCard,
  Pick<SkillDef, 'innate' | 'hooks' | 'modifiers'>
>;

export const INVASION_CARD_SKILLS: SkillDef[] = [
  ...INVASION_CARDS.map((card): SkillDef => ({
    id: `invasion.card.${card}`,
    name: INVASION_CARD_COPY[card].name,
    tags: ['passive'],
    targeting: { side: 'self' },
    effects: [],
    ...cardEffects[card],
  })),
];

export const INVASION_CARD_STATUSES: StatusDef[] = [
  {
    id: 'invasion.card.haste',
    name: '疾行',
    kind: 'invasion.card.haste',
    category: 'buff',
    dispellable: false,
    extendable: false,
    ticks: 'roundEnd',
    speedMod: 'floor(target.speed * 0.2)',
  },
  {
    id: 'invasion.card.clarity',
    name: '明心',
    kind: 'invasion.card.clarity',
    category: 'buff',
    dispellable: false,
    untilBattleEnd: true,
    persistWhenDowned: true,
    consumeToBlockSeal: true,
  },
  {
    id: 'invasion.card.assault',
    name: '破军',
    kind: 'invasion.card.assault',
    category: 'buff',
    dispellable: false,
    damageDealtPhysical: 1.12,
    damageDealtSpell: 1.12,
  },
  {
    id: 'invasion.card.guard',
    name: '镇岳',
    kind: 'invasion.card.guard',
    category: 'buff',
    dispellable: false,
    damageTakenPhysical: 0.88,
    damageTakenSpell: 0.88,
  },
  {
    id: 'invasion.card.healing',
    name: '回春',
    kind: 'invasion.card.healing',
    category: 'buff',
    dispellable: false,
    healDealt: 1.2,
  },
];

export { INVASION_ENEMY_REVISION, invasionEnemyCatalog } from './enemies.js';
