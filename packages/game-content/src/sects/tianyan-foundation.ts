import { statusesOf } from '@daoyou/combat-core/units';
import type { Unit } from '@daoyou/combat-core/types';
import { TIANYAN_ELEMENTS, TIANYAN_MARK_IDS, TIANYAN_REACTIONS, TIANYAN_SKILL_ELEMENTS } from './tianyan-pack.js';
export { TIANYAN_ELEMENTS, TIANYAN_REACTIONS, TIANYAN_STATUSES } from './tianyan-pack.js';

export const TIANYAN_MARK_KIND = 'tianyan.status.mark';
export type TianyanElement = (typeof TIANYAN_ELEMENTS)[number];
export const TIANYAN_FACT = {
  Started: 'tianyan_started',
  Generate: 'tianyan_generate_round',
  Overcome: 'tianyan_overcome_round',
  ControlReady: 'tianyan_control_ready',
  Heaven: 'tianyan_heaven_round',
} as const;
export const tianyanMarkId = (element: TianyanElement) =>
  TIANYAN_MARK_IDS[element];
export const tianyanNodePassive = (node: string) =>
  'tianyan.passive.mobile.' + node;
export const tianyanElementOf = (id: string) =>
  TIANYAN_SKILL_ELEMENTS.get(id);
export const tianyanMarkOf = (unit: Unit) =>
  TIANYAN_ELEMENTS.find((element) =>
    statusesOf(unit).some((status) => status.id === tianyanMarkId(element)),
  );
export function tianyanReactionOf(unit: Unit, element: TianyanElement) {
  const mark = tianyanMarkOf(unit);
  return TIANYAN_REACTIONS[element].find((reaction) => reaction.mark === mark);
}
