import { StatusCategory, TickKind } from '@daoyou/combat-core/enums';
import type { StatusDef } from '@daoyou/combat-core/types';

// Classify the effect rather than its sect or ID. Mixed rule/command states
// remain excluded even when they also carry a numeric bonus.
const numericFields = new Set([
  'speedMod', 'attrMods', 'damageTakenPhysical', 'damageTakenSpell', 'damageDealtPhysical',
  'damageDealtSpell', 'healTaken', 'healDealt', 'physicalDefenseIgnore', 'damageTakenFromSource', 'sealHitTakenFactor',
]);
const numericMetadata = new Set([
  'id', 'name', 'description', 'kind', 'category', 'school', 'sourceBound', 'snapshotModifiers',
  'expireSameRound', 'maxStacks', 'extendable', 'priority', 'keepLongestDuration', 'untilBattleEnd', 'consumeAfterDamagingAction',
]);
const numericModifierFields = new Set([
  'damageBonus', 'damageTakenBonus', 'allDamageTakenBonus', 'damageTakenAdd',
  'defenseIgnoreAdd', 'critChanceAdd', 'physicalFuryChanceAdd', 'sealResistanceAdd', 'healTaken', 'healDealt',
]);

export function classifyManualStatuses(statuses: StatusDef[]): StatusDef[] {
  return statuses.map((status) => {
    if (status.dispellable === false || status.dispelClass) return status;
    let dispelClass: string | undefined;
    if (status.category === StatusCategory.Dot && status.onTick?.type === TickKind.Dot &&
        ((status.onTick.ratioOfMaxHp ?? 0) > 0 ||
          (typeof status.onTick.hpPower === 'string' || (status.onTick.hpPower ?? 0) > 0)))
      dispelClass = 'hp-dot';
    else if (status.category === StatusCategory.Control && !status.blocksRevive)
      dispelClass = 'seal';
    else if (status.category === StatusCategory.Buff || status.category === StatusCategory.Debuff) {
      const numeric = Object.keys(status).some(key => numericFields.has(key)) || (status.modifiers?.length ?? 0) > 0;
      const pure = Object.keys(status).every(key => numericFields.has(key) || numericMetadata.has(key) || key === 'dispellable' || key === 'modifiers');
      const modifiers = status.modifiers?.every(modifier => Object.keys(modifier).every(key => key === 'when'
        ? Object.keys(modifier.when ?? {}).every(condition => condition === 'requireKind' || condition === 'damageOrigins')
        : numericModifierFields.has(key)));
      if (numeric && pure && modifiers !== false)
        dispelClass = status.category === StatusCategory.Buff ? 'numeric-buff' : 'numeric-debuff';
    }
    return dispelClass ? { ...status, dispelClass } : status;
  });
}
