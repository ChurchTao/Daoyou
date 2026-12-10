import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { createUnit } from '@daoyou/combat-core/units';
import { evalExpr } from '@daoyou/combat-core/expr';
import { ExprFn, ExprVar } from '@daoyou/combat-core/enums';
import { SECT_SKILL_LEARNING } from './skill-learning.js';

const formulaFields = new Set(['applicationLevel', 'chanceFactor', 'sealBaseAdd', 'resultFactorMultiplier', 'forceSeal', 'sealLevelFallback', 'baseAdjustment', 'directAdjustment', 'postSplashPower', 'lateCritMultiplierAdd', 'sealBase', 'trials', 'defenseIgnore', 'defensiveResultAdd', 'capacity', 'rate', 'targetCondition', 'selfCleanseWhen', 'basePower', 'standingHeal', 'hp', 'maxCount', 'minTargets', 'cap', 'coeff', 'priority', 'sealHitAdd', 'sealChanceCeilAdd', 'damageResultFactor', 'resultFactor', 'finalDamageAdd', 'barrierDamageBonus', 'immediateWhen', 'redirectOnFullWhen', 'sealChanceFactor', 'allDamageTakenBonus', 'hitAdd', 'expression', 'requirement', 'extraCount', 'extraChance', 'hpRatio', 'hpCap', 'hpPower', 'mpCap', 'costMp', 'costHp', 'attackAdd', 'targetCount', 'count', 'power', 'duration', 'speedMod', 'priority', 'value', 'factor', 'maxGainPerAction', 'followPower', 'healingPower', 'sealChanceAdd', 'damageTakenAdd', 'damageTakenBonus', 'physicalFuryChanceAdd', 'sealResistanceAdd', 'damageBonus', 'damageAdd', 'physicalAttackAdd', 'barrierPowerAdd', 'hits', 'physicalDefenseAdd', 'magicDefenseAdd', 'critChanceAdd', 'critMultiplierAdd', 'defenseIgnoreAdd', 'protectedDamageBonus', 'recoverySkipChance', 'targetCountAdd', 'chance', 'amount', 'aimCount', 'finalAdd', 'ownedPetHpCostRatio', 'maxGainPerRound']);
const allowedVariables = new Set<string>([
  'fact.youdu_emptiness', 'targetIsNpc', 'statusApplied', 'targetMatchesRequestedPrimary', 'targetUntargetable', 'hasStatus.youdu.status.stealth', 'targetFact.isBeast',
  'fact.youdu_poison_tick', 'fact.youdu_poison_finisher', 'fact.youdu_rage_heal',
  ...ATTR_NAMES, ...Object.values(ExprVar), ...Object.values(ExprFn), 'resource.combat.resource.rage', 'targetResource.combat.resource.rage', 'allyStandingPlayers', 'allyStandingPets', 'ownStandingPet', 'ownPetHp', 'ownPetMaxHp', 'heal', 'healBase', 'actionTargetCount', 'actionTargetIndex', 'injuredAllyCount',
  ...ATTR_NAMES.flatMap(attr => ['source.' + attr, 'target.' + attr, 'primaryTarget.' + attr, 'initialSource.' + attr]), 'enemyCount', 'source.level', 'target.level', 'originalResourceCost', 'round', 'roundHpDamage', 'enemyDownedPlayers', 'allyDownedPlayers', 'allyMaxMagicAtk', 'actionKillsTarget', 'targetDeployedPets', 'enemyPlayers', 'targetIsPet', 'targetIsPlayer', 'targetIsSelf', 'target.wound', 'normalTarget', 'enemyPlayerCount', 'guardUsedThisRound', 'targetGuardUsedThisRound', 'combatEnded', 'reviveBlocked', 'targetDelayedRevival', 'targetSpellAttackedBySourceThisRound', 'targetSpellHitBySourceThisRound', 'wound', 'statusDuration', 'removedStatusRounds', 'removedStatusSkillLevel', 'lastDirectPhysicalKillRound', 'actionInitialSpeed',
]);
const expressionUnit = createUnit({ id: 'config-validation', name: '配置校验', kind: 'npc', side: 0, slot: 0, level: 180, attrs: { hp: 1000, maxHp: 1000, speed: 10, physicalAtk: 10, physicalDef: 10 } }, 0);
export function validateSectExpressions(pack: unknown, issue: (path: (string | number)[], message: string) => void, learning = SECT_SKILL_LEARNING, statusIds?: ReadonlySet<string>) {
  function walk(value: unknown, path: (string | number)[], formula = false, sampleNames?: ReadonlySet<string>, afterHits = false, targetGroupNames?: ReadonlySet<string>) {
    if (typeof value === 'string' && formula) {
      try {
        for (const name of value.match(/[A-Za-z_][A-Za-z0-9_.]*/g) ?? []) {
          if (name === ExprVar.SampleCount || name === ExprVar.SampleTotal) {
            if (!sampleNames) throw new Error('抽样结果只能在对应效果内读取：' + name);
            continue;
          }
          if (name.startsWith('sampleValue.')) {
            if (!sampleNames?.has(name.slice('sampleValue.'.length))) throw new Error('未知抽样快照引用：' + name);
            continue;
          }
          if (name === 'targetGroupIndex') {
            if (!targetGroupNames) throw new Error('目标组席位只能在对应效果内读取');
            continue;
          }
          if (name.startsWith('targetGroupValue.')) {
            if (!targetGroupNames?.has(name.slice('targetGroupValue.'.length))) throw new Error('未知目标组快照引用：' + name);
            continue;
          }
          if (name === ExprVar.ResolvedHits && !afterHits) throw new Error('有效打击段数只能在该段结算后读取：' + name);
          if (/^initialFact\.[a-z][a-z0-9_]*$/.test(name)) continue;
          if (/^actionFact\.[a-z][a-z0-9_]*$/.test(name)) continue;
          if (/^borrowedPassive\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/.test(name)) continue;
          if (/^(?:initialOwnedTargetStatus|targetStatusTickLevel|paidBarrier|targetFact|targetFactFromSource|sourceTag|originalResourceCost|allySchoolCount)\.[a-z][a-z0-9_.]*$/.test(name)) continue;
          const ref = /^(?:known|knownSkillLevel|sourceSkillLevel|targetKnown|allyStandingPassiveCount|borrowedPassiveCount)\.([a-z]+\.(?:skill|passive)\.[a-z0-9_.]+)$/.exec(name);
          if (ref) {
            if (!Object.hasOwn(learning.skills, ref[1])) throw new Error('未知表达式引用：' + name);
            continue;
          }
          const statusRef = /^(?:hasStatus|statusStacks|statusRounds|ownedTargetStatus|initialOwnedTargetStatus)\.(.+)$/.exec(name);
          if (name.startsWith('targetBeforeRefresh.')) {
            if ((path.at(-1) !== 'applicationLevel' && !path.includes('appliedSnapshot')) || !ATTR_NAMES.some(attr => name === 'targetBeforeRefresh.' + attr))
              throw new Error('仅能在状态施加等级中读取刷新前属性：' + name);
            continue;
          }
          if (statusIds && statusRef) {
            if (!statusIds.has(statusRef[1])) throw new Error('未知状态引用：' + name);
            continue;
          }
          if (!allowedVariables.has(name) && !/^targetFact\.tianyan_(slow|take_rage_round|(?:spell|phys)_(?:break|melt))$/.test(name) && !/^(?:fact\.lingxiao_[a-z_]+|statusRounds\.lingxiao\.[a-z0-9_.]+|effective\.speed|targetEffective\.speed)$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.bailu\.(?:skill|passive)\.[a-z0-9_.]+|fact\.bailu_[a-z0-9_]+|(?:statusRounds|statusStacks|targetStatusRounds|ownedTargetStatus|ownedEnemyStatusCount|targetStatusAge)\.bailu\.[a-z0-9_.]+)$/.test(name) && !/^(known\.tianyan\.(skill|passive)\.[a-z0-9_.]+|hasStatus\.tianyan\.status\.[a-z0-9_.]+|fact\.tianyan_[a-z0-9_]+)$/.test(name) && !/^(known\.jiujie\.(skill|passive)\.[a-z0-9_.]+|resource\.jiujie\.resource\.[a-z_]+|fact\.(jiujie_[a-z0-9_]+|spiritPoints|lingyaoMagicAtk|metalWindThunderEquipmentCount|thunderMethodLevel)|(?:statusRounds|targetStatusRounds|ownedTargetStatus|initialOwnedTargetStatus|enemyStatus)\.jiujie\.[a-z0-9_.]+|effective\.[a-zA-Z]+|targetEffective\.[a-zA-Z]+)$/.test(name) && !/^((?:known|targetKnown)\.wuxiang\.(skill|passive)\.[a-z0-9_.]+|(?:resource|resourceMax|nativeResource)\.wuxiang\.resource\.[a-z_]+|fact\.(wuxiang_[a-z0-9_]+|beltMaxHp|beltPhysicalDef)|(?:statusRounds|statusStacks|targetStatusRounds|ownedTargetStatus)\.(?:wuxiang|youdu)\.[a-z0-9_.]+|effective\.(?:healPower|physicalAtk|physicalDef)|allyTagCount\.[a-z_.]+)$/.test(name) && !/^(enemyStatus|allyStatus)\.youdu\.[a-z_]+$/.test(name) && !/^(resource\.lingxiao\.resource\.[a-z_]+|uses\.(?:lingxiao|youdu)\.skill\.[a-z_]+|fact\.(weaponDamage|weaponXuanfengLevel|weaponXuanfengAttack|metalFireWindEquipmentCount))$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.wanqiao\.(?:skill|passive)\.[a-z0-9_.]+|resource(?:Max)?\.wanqiao\.resource\.[a-z_]+|fact\.(?:wanqiao_[a-z0-9_]+|woodEquipmentCount|fireEquipmentCount|changshengMaxHp)|(?:statusRounds|targetStatusRounds|ownedTargetStatus|ownedTargetStatusStacks|ownedTargetStatusRounds|ownedTargetStatusSkillLevel|ownedEnemyStatusCount|targetStatusAge|hasStatus)\.wanqiao\.[a-z0-9_.]+)$/.test(name) && !/^(?:(?:known|knownSkillLevel)\.xiaoyue\.(?:skill|passive)\.[a-z0-9_.]+|fact\.xiaoyue_[a-z0-9_]+|(?:ownedTargetStatusStacks|hasStatus|statusStacks|statusRounds|statusAge|targetStatusRounds)\.xiaoyue\.[a-z0-9_.]+)$/.test(name)) throw new Error('未知表达式标识：' + name);
        }
        evalExpr(value, { source: expressionUnit, target: expressionUnit, skillLevel: 180, targets: 5 });
      } catch (error) { issue(path, String(error)); }
    } else if (Array.isArray(value)) value.forEach((child, i) => walk(child, [...path, i], false, sampleNames, afterHits, targetGroupNames));
    else if (value && typeof value === 'object') {
      const sampling = 'type' in value && value.type === 'sampleCount';
      const grouping = 'type' in value && value.type === 'withTargets';
      const snapshots = new Set(Object.keys('snapshots' in value ? value.snapshots ?? {} : {}));
      const memberSnapshots = Object.keys('memberSnapshots' in value ? value.memberSnapshots ?? {} : {});
      for (const [key, child] of Object.entries(value)) {
        const parentKey = String(path.at(-1));
        if (key === 'applierPassive' && typeof child === 'string' && !Object.hasOwn(learning.skills, child))
          issue([...path, key], '施加者被动引用不存在：' + child);
        const formula = key === 'value' && 'operation' in value && value.operation === 'setDescription' ? false :
          formulaFields.has(key) || ['formulaTargets', 'rankBy', 'resultPercent', 'magicAttackAdd'].includes(key) ||
          (key === 'stacks' && 'type' in value && value.type === 'modifyStatusStacks') ||
          ['attrMods', 'attrModsPerStack', 'chanceByClass', 'damageTakenSnapshot', 'snapshots', 'memberSnapshots', 'nameValues'].includes(parentKey);
        const names = sampling && key === 'effects' ? snapshots :
          sampling && key === 'snapshots' ? new Set<string>() : sampleNames;
        const groupNames = grouping && (key === 'effects' || key === 'beforeEffects') ? new Set([...targetGroupNames ?? [], ...snapshots, ...memberSnapshots]) :
          grouping && key === 'memberSnapshots' ? new Set([...targetGroupNames ?? [], ...snapshots]) : targetGroupNames;
        walk(child, [...path, key], formula, names, afterHits || key === 'afterHits', groupNames);
      }
    }
  }

  walk(pack, []);
}
