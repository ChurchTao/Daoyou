import type { AttrName } from '@daoyou/combat-core/constants';

/** Panel probabilities are ratios. Point-based contributions retain their integer rounding. */
export function floorPanelValue(attr: AttrName, value: number): number {
  return attr === 'critRate' || attr === 'spellCritRate' || attr === 'physicalFuryRate'
    ? value
    : Math.floor(value);
}

export function levelPanelValue(attr: AttrName, perLevel: number, level: number): number {
  return floorPanelValue(attr, Math.round(perLevel * 1_000_000) * level / 1_000_000);
}
