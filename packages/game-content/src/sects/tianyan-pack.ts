import { EffectType } from '@daoyou/combat-core/enums';
import { compileCombatPack, parseCombatPack } from './combat-pack.js';
import raw from './data/tianyan-combat.json' with { type: 'json' };

export const TIANYAN_COMBAT = compileCombatPack(parseCombatPack(raw, 'tianyan'));
export const TIANYAN_SKILLS = TIANYAN_COMBAT.baseSkills;
export const TIANYAN_STATUSES = TIANYAN_COMBAT.statuses;

export const TIANYAN_ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'] as const;
type Element = typeof TIANYAN_ELEMENTS[number];
type Reaction = { name: string; mark: Element; kind: 'generate' | 'overcome' };

export const TIANYAN_MARK_IDS = Object.fromEntries(TIANYAN_ELEMENTS.map(element =>
  [element, 'tianyan.status.mark.' + element],
)) as Record<Element, string>;

export const TIANYAN_SKILL_ELEMENTS = new Map(TIANYAN_ELEMENTS.map(element =>
  ['tianyan.skill.' + element, element],
));

function reactionsFor(element: Element): Reaction[] {
  const { definition } = TIANYAN_COMBAT.skill('tianyan.skill.' + element);
  const reactions: Reaction[] = [];
  for (const effect of definition.effects) {
    if (effect.type !== EffectType.ChooseEffects) continue;
    for (const choice of effect.choices) {
      const mark = TIANYAN_ELEMENTS.find(mark => choice.when?.requireStatusIds?.includes(TIANYAN_MARK_IDS[mark]));
      if (!mark) continue;
      for (const strike of choice.effects) {
        if ((strike.type !== EffectType.Strike || strike.kind !== 'spell')) continue;
        for (const notice of strike.beforeAttack ?? []) {
          if (notice.type !== EffectType.EmitMechanic) continue;
          if (notice.mechanicId === 'tianyan.reaction.generate')
            reactions.push({ name: notice.name, mark, kind: 'generate' });
          if (notice.mechanicId === 'tianyan.reaction.overcome')
            reactions.push({ name: notice.name, mark, kind: 'overcome' });
        }
      }
    }
  }
  return reactions;
}

/** The battle preview and command selection share the authored reaction branches. */
export const TIANYAN_REACTIONS = Object.fromEntries(TIANYAN_ELEMENTS.map(element =>
  [element, reactionsFor(element)],
)) as Record<Element, Reaction[]>;
