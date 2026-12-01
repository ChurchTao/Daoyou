import type {
  CombatModifier,
  EffectWhen,
  SkillEffect,
  SkillHook,
} from '@daoyou/combat-core/types';
import {
  TIANYAN_FOUNDATION,
  type TianyanElementV1,
} from './tianyan-foundation.js';

const { elements } = TIANYAN_FOUNDATION;
export const TIANYAN_HARMONY = 'tianyan.passive.harmony';
export const TIANYAN_CHAOS_READY = 'tianyan_chaos_ready';
const tianyanLitFact = (element: TianyanElementV1) => 'tianyan_lit_' + element;
const self = { side: 'self' } as const;
const known = 'known.' + TIANYAN_HARMONY;
const ready = 'fact.' + TIANYAN_CHAOS_READY;

export function tianyanLitMarkIds(
  facts: Record<string, number> | undefined,
): string[] {
  return elements
    .filter((e) => facts?.[tianyanLitFact(e.element)])
    .map((e) => e.markId);
}

function light(
  element: TianyanElementV1,
  value: number,
  when: EffectWhen,
): SkillEffect {
  return {
    type: 'modifyFact',
    key: tianyanLitFact(element),
    value,
    targeting: self,
    when,
  };
}

export const tianyanOpeningLight: SkillHook = {
  on: 'onRoundStart',
  when: { expression: 'round==1' },
  aim: 'self',
  effects: elements.map(({ element, markId }) =>
    light(element, 1, { requireStatusIds: [markId] }),
  ),
};

export function compileTianyanHarmony(
  element: TianyanElementV1,
  generatesFrom: TianyanElementV1,
) {
  const oldMark = elements.find((e) => e.element === generatesFrom)!.markId;
  const otherLights = elements.filter(
    (e) => e.element !== element && e.element !== generatesFrom,
  );
  const completes = [
    'hasStatus.' + oldMark,
    ...otherLights.map((e) => 'fact.' + tianyanLitFact(e.element)),
  ].join('*');
  const empowered = { expression: `${known}*max(${ready},${completes})` };
  const modifier: CombatModifier = {
    defenseIgnoreAdd: 0.4,
    when: {
      ...empowered,
      skillIds: [elements.find((e) => e.element === element)!.skillId],
      requireKind: 'spell',
      damageOrigins: ['action-direct'],
    },
  };
  const collecting = {
    expression: `${known}*(1-${ready})`,
    requireStatusIds: [oldMark],
  };
  const spending = { expression: `${known}*${ready}` };
  // Use the previous ready flag throughout the cast. The fifth light empowers this
  // cast immediately. The next successful elemental cast starts the new cycle.
  const successEffects: SkillEffect[] = [
    {
      type: 'emitMechanic',
      mechanicId: 'tianyan.reaction.chaos',
      name: '混沌',
      targeting: self,
      when: empowered,
    },
    light(generatesFrom, 1, collecting),
    light(element, 1, collecting),
    ...elements.map((e) =>
      light(e.element, Number(e.element === element), spending),
    ),
    {
      type: 'modifyFact',
      key: TIANYAN_CHAOS_READY,
      targeting: self,
      when: { expression: known },
      value: elements.map((e) => 'fact.' + tianyanLitFact(e.element)).join('*'),
    },
  ];
  return { modifier, successEffects };
}
