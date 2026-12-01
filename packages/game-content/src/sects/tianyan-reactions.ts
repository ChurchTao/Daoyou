import type {
  CombatModifier,
  EffectWhen,
  SkillEffect,
} from '@daoyou/combat-core/types';
import {
  TIANYAN_FOUNDATION,
  type TianyanElementV1,
  type TianyanReactionDefV1,
} from './tianyan-foundation.js';
import { compileTianyanHarmony } from './tianyan-harmony.js';

export const TIANYAN_DOUBLE_READY_ROUND = 'tianyan_double_ready_round';
const doubleReady = `known.tianyan.passive.severance*(round>=fact.${TIANYAN_DOUBLE_READY_ROUND})`;
const self = { side: 'self' } as const;

export function compileTianyanReactions(element: TianyanElementV1) {
  const { reactions, elements } = TIANYAN_FOUNDATION;
  const skillId = elements.find((e) => e.element === element)!.skillId;
  const primary = reactions.filter((r) => r.newElement === element);
  const generates = primary.find((r) => r.kind === 'generate')!;
  const overcomes = primary.find((r) => r.kind === 'overcome')!;
  const doubleSlot = element === 'wood' || element === 'earth' ? 'all' : 'primary';
  // The old mark attacks the element it normally overcomes.
  const secondary = reactions.find(
    (r) => r.kind === 'overcome' && r.newElement === overcomes.oldElement,
  )!;
  const harmony = compileTianyanHarmony(element, generates.oldElement);
  const effects: SkillEffect[] = [];
  const modifiers: CombatModifier[] = [harmony.modifier];
  function addReaction(
    reaction: TianyanReactionDefV1,
    old: TianyanElementV1,
    double: boolean,
  ) {
    const mark = elements.find((e) => e.element === old)!.markId;
    function condition(when?: EffectWhen, enemyScoped = false): EffectWhen {
      return {
        ...when,
        requireStatusIds: [mark],
        ...(double && {
          expression:
            when?.expression === undefined
              ? doubleReady
              : `(${when.expression})*${doubleReady}`,
          ...(enemyScoped && { targetSlot: doubleSlot }),
        }),
      };
    }
    effects.push({
      type: 'emitMechanic',
      mechanicId: reaction.id,
      name: double ? '镇世·' + reaction.name : reaction.name,
      targeting: self,
      when: condition(),
    });
    for (const effect of reaction.effects)
      effects.push({
        ...effect,
        when: condition(effect.when, effect.targeting?.side !== 'self'),
      });
    for (const modifier of reaction.modifiers ?? [])
      modifiers.push({
        ...modifier,
        when: { ...condition(modifier.when, true), skillIds: [skillId] },
      });
  }
  for (const reaction of primary)
    addReaction(reaction, reaction.oldElement, false);
  addReaction(secondary, overcomes.oldElement, true);
  const successEffects: SkillEffect[] = [
    ...harmony.successEffects,
    {
      type: 'modifyFact',
      key: TIANYAN_DOUBLE_READY_ROUND,
      value: 'round+3',
      targeting: self,
      when: {
        expression: doubleReady,
        requireStatusIds: [
          elements.find((e) => e.element === overcomes.oldElement)!.markId,
        ],
      },
    },
  ];
  return { effects, modifiers, successEffects };
}
