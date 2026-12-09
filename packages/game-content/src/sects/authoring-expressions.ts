import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { createUnit } from '@daoyou/combat-core/units';
import { evalExpr } from '@daoyou/combat-core/expr';
import { ExprFn, ExprVar } from '@daoyou/combat-core/enums';

const formulaFields = new Set(['sealHitAdd', 'sealChanceCeilAdd', 'damageResultFactor', 'resultFactor', 'finalDamageAdd', 'barrierDamageBonus', 'healingPerRound', 'sealChanceFactor', 'allDamageTakenBonus', 'hitAdd', 'expression', 'requirement', 'extraCount', 'extraChance', 'hpRatio', 'hpCap', 'hpPower', 'mpCap', 'costMp', 'costHp', 'attackAdd', 'targetCount', 'count', 'power', 'duration', 'speedMod', 'priority', 'value', 'factor', 'maxGainPerAction', 'followPower', 'healingPower', 'sealChanceAdd', 'damageTakenAdd', 'damageTakenBonus', 'physicalFuryChanceAdd', 'sealResistanceAdd', 'damageBonus', 'damageAdd', 'physicalAttackAdd', 'barrierPowerAdd', 'hits', 'physicalDefenseAdd', 'magicDefenseAdd', 'critChanceAdd', 'critMultiplierAdd', 'defenseIgnoreAdd', 'protectedDamageBonus', 'recoverySkipChance', 'targetCountAdd', 'chance', 'amount', 'aimCount', 'finalAdd', 'ownedPetHpCostRatio', 'maxGainPerRound']);
const allowedVariables = new Set<string>([
  ...ATTR_NAMES, ...Object.values(ExprVar), ...Object.values(ExprFn), 'allyStandingPlayers', 'allyStandingPets', 'ownStandingPet', 'ownPetHp', 'ownPetMaxHp', 'heal', 'actionTargetCount', 'actionTargetIndex', 'injuredAllyCount',
  ...ATTR_NAMES.flatMap(attr => ['source.' + attr, 'target.' + attr]), 'enemyCount', 'source.level', 'target.level', 'originalResourceCost', 'round', 'roundHpDamage', 'enemyDownedPlayers', 'allyDownedPlayers', 'allyMaxMagicAtk', 'actionKillsTarget', 'targetDeployedPets', 'enemyPlayers', 'targetIsPet', 'targetIsPlayer', 'normalTarget', 'enemyPlayerCount', 'guardUsedThisRound', 'targetGuardUsedThisRound', 'combatEnded', 'reviveBlocked', 'targetDelayedRevival', 'targetSpellAttackedBySourceThisRound', 'targetSpellHitBySourceThisRound', 'wound', 'statusDuration', 'removedStatusRounds', 'removedStatusSkillLevel', 'lastDirectPhysicalKillRound', 'actionInitialSpeed',
]);
const expressionUnit = createUnit({ id: 'config-validation', name: '配置校验', kind: 'npc', side: 0, slot: 0, level: 180, attrs: { hp: 1000, maxHp: 1000, speed: 10, physicalAtk: 10, physicalDef: 10 } }, 0);
export function validateSectExpressions(pack: unknown, issue: (path: (string | number)[], message: string) => void) {
function walk(value: unknown, path: (string | number)[], formula = false) {
  if (typeof value === 'string' && formula) {
    try {
      for (const name of value.match(/[A-Za-z_][A-Za-z0-9_.]*/g) ?? [])
        if (!allowedVariables.has(name) && !/^(?:fact\.lingxiao_[a-z_]+|statusRounds\.lingxiao\.[a-z0-9_.]+|effective\.speed|targetEffective\.speed)$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.bailu\.(?:skill|passive)\.[a-z0-9_.]+|fact\.bailu_[a-z0-9_]+|(?:statusRounds|statusStacks|targetStatusRounds|ownedTargetStatus|ownedEnemyStatusCount|targetStatusAge)\.bailu\.[a-z0-9_.]+)$/.test(name) && !/^(known\.tianyan\.(skill|passive)\.[a-z0-9_.]+|hasStatus\.tianyan\.status\.[a-z0-9_.]+|fact\.tianyan_[a-z0-9_]+)$/.test(name) && !/^(known\.jiujie\.(skill|passive)\.[a-z0-9_.]+|resource\.jiujie\.resource\.[a-z_]+|fact\.(jiujie_[a-z0-9_]+|spiritPoints|lingyaoMagicAtk|metalWindThunderEquipmentCount|thunderMethodLevel)|(?:statusRounds|targetStatusRounds|ownedTargetStatus|enemyStatus)\.jiujie\.[a-z0-9_.]+|effective\.[a-zA-Z]+|targetEffective\.[a-zA-Z]+)$/.test(name) && !/^((?:known|targetKnown)\.wuxiang\.(skill|passive)\.[a-z0-9_.]+|resource\.wuxiang\.resource\.[a-z_]+|fact\.(wuxiang_[a-z0-9_]+|beltMaxHp|beltPhysicalDef)|(?:statusRounds|targetStatusRounds|ownedTargetStatus)\.(?:wuxiang|youdu)\.[a-z0-9_.]+|effective\.(?:healPower|physicalAtk|physicalDef)|allyTagCount\.[a-z_.]+)$/.test(name) && !/^(enemyStatus|allyStatus)\.youdu\.[a-z_]+$/.test(name) && !/^(resource\.lingxiao\.resource\.[a-z_]+|uses\.(?:lingxiao|youdu)\.skill\.[a-z_]+|fact\.(weaponDamage|weaponXuanfengLevel|weaponXuanfengAttack|metalFireWindEquipmentCount))$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.wanqiao\.(?:skill|passive)\.[a-z0-9_.]+|resource\.wanqiao\.resource\.[a-z_]+|fact\.(?:wanqiao_[a-z0-9_]+|woodEquipmentCount|fireEquipmentCount|changshengMaxHp)|(?:statusRounds|targetStatusRounds|ownedTargetStatus|ownedTargetStatusStacks|ownedTargetStatusRounds|ownedTargetStatusSkillLevel|ownedEnemyStatusCount|targetStatusAge|hasStatus)\.wanqiao\.[a-z0-9_.]+)$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.xiaoyue\.(?:skill|passive)\.[a-z0-9_.]+|fact\.xiaoyue_[a-z0-9_]+|(?:ownedTargetStatusStacks|hasStatus|statusStacks|statusRounds|statusAge)\.xiaoyue\.[a-z0-9_.]+)$/.test(name)) throw new Error('未知表达式标识：' + name);
      evalExpr(value, { source: expressionUnit, target: expressionUnit, skillLevel: 180, targets: 5 });
    } catch (error) { issue(path, String(error)); }
  } else if (Array.isArray(value)) value.forEach((child, i) => walk(child, [...path, i]));
  else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value))
    walk(child, [...path, key], key === 'value' && 'operation' in value &&
      (value.operation === 'setTargetingSide' || value.operation === 'setDescription')
      ? false
      : formulaFields.has(key) || path[path.length - 1] === 'attrMods');
}

  walk(pack, []);
}
