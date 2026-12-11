import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { createUnit } from '@daoyou/combat-core/units';
import { evalExpr } from '@daoyou/combat-core/expr';
import { EffectType, ExprFn, ExprVar } from '@daoyou/combat-core/enums';
import { combatSymbols, validateCombatReferences, validateStatusReactionCycles } from './authoring-symbols.js';
import { SECT_SKILL_LEARNING } from './skill-learning.js';

const formulaFields = new Set(['applicationLevel', 'chanceFactor', 'sealBaseAdd', 'resultFactorMultiplier', 'forceSeal', 'sealLevelFallback', 'baseAdjustment', 'directAdjustment', 'postSplashPower', 'lateCritMultiplierAdd', 'sealBase', 'trials', 'defenseIgnore', 'defensiveResultAdd', 'capacity', 'rate', 'targetCondition', 'selfCleanseWhen', 'basePower', 'standingHeal', 'hp', 'maxCount', 'minTargets', 'cap', 'coeff', 'priority', 'sealHitAdd', 'sealChanceCeilAdd', 'damageResultFactor', 'resultFactor', 'finalDamageAdd', 'barrierDamageBonus', 'immediateWhen', 'redirectOnFullWhen', 'sealChanceFactor', 'allDamageTakenBonus', 'hitAdd', 'expression', 'requirement', 'extraCount', 'extraChance', 'hpRatio', 'hpCap', 'hpPower', 'mpCap', 'costMp', 'costHp', 'attackAdd', 'targetCount', 'count', 'power', 'duration', 'speedMod', 'priority', 'value', 'factor', 'maxGainPerAction', 'followPower', 'healingPower', 'sealChanceAdd', 'damageTakenAdd', 'damageTakenBonus', 'physicalFuryChanceAdd', 'sealResistanceAdd', 'damageBonus', 'damageAdd', 'physicalAttackAdd', 'barrierPowerAdd', 'hits', 'physicalDefenseAdd', 'magicDefenseAdd', 'critChanceAdd', 'critMultiplierAdd', 'defenseIgnoreAdd', 'protectedDamageBonus', 'recoverySkipChance', 'targetCountAdd', 'chance', 'amount', 'aimCount', 'finalAdd', 'maxGainPerRound']);
const allowedVariables = new Set<string>([
  'targetIsNpc', 'statusApplied', 'targetMatchesRequestedPrimary', 'targetUntargetable', 'entryRound', 'spellActionsSinceEntry', 'allyPetSkillUnused',
  ...ATTR_NAMES, ...Object.values(ExprVar), ...Object.values(ExprFn), 'resource.combat.resource.rage', 'targetResource.combat.resource.rage', 'allyStandingPlayers', 'allyStandingPets', 'ownStandingPet', 'ownPetHp', 'ownPetMaxHp', 'heal', 'healBase', 'actionTargetCount', 'actionTargetIndex', 'injuredAllyCount',
  ...ATTR_NAMES.flatMap(attr => ['source.' + attr, 'target.' + attr, 'primaryTarget.' + attr, 'initialSource.' + attr]), 'enemyCount', 'source.level', 'target.level', 'originalResourceCost', 'round', 'roundHpDamage', 'roundHpLoss', 'enemyDownedPlayers', 'allyDownedPlayers', 'allyMaxMagicAtk', 'actionKillsTarget', 'targetDeployedPets', 'enemyPlayers', 'targetIsPet', 'targetIsPlayer', 'targetIsSelf', 'target.wound', 'normalTarget', 'enemyPlayerCount', 'guardUsedThisRound', 'targetGuardUsedThisRound', 'combatEnded', 'reviveBlocked', 'targetDelayedRevival', 'targetSpellAttackedBySourceThisRound', 'targetSpellHitBySourceThisRound', 'wound', 'statusDuration', 'removedStatusRounds', 'removedStatusSkillLevel', 'lastDirectPhysicalKillRound', 'actionInitialSpeed',
]);
const expressionUnit = createUnit({ id: 'config-validation', name: '配置校验', kind: 'npc', side: 0, slot: 0, level: 180, attrs: { hp: 1000, maxHp: 1000, speed: 10, physicalAtk: 10, physicalDef: 10 } }, 0);

const strikeResult = [ExprVar.StrikeDispelCount, ExprVar.StrikeDispelLimit, ExprVar.StrikeOverkill, ExprVar.StrikeDefeated, ExprVar.HpDamage];
const hitEvent = [ExprVar.StrikeCrit, ExprVar.UnprotectedDamage, ExprVar.HpDamage];
const attackResult = [ExprVar.AttackHitCount, ExprVar.AttackDefeatCount, ExprVar.AttackPrimaryHit,
  ExprVar.AttackPrimaryDefeated, ExprVar.AttackPrimaryHpDamage];
const actionResult = [ExprVar.PhysicalStrikeAttempts, ExprVar.DirectPhysicalDefeatCount, ExprVar.DirectPhysicalDefeatedTarget];
const statusChanges = [ExprVar.ChangedStatusCount, ExprVar.TargetChangedStatusCount, ExprVar.ChangedOrdinarySealCount, ExprVar.ChangedCurrentRoundSealCount];
const healingResult = [ExprVar.RestoredCount, ExprVar.RestoredPlayerCount];
const phaseFields = new Set<string>([...strikeResult, ...hitEvent, ...attackResult, ...actionResult, ...statusChanges, ...healingResult,
  'statusDuration', 'heal', ExprVar.ResolvedHits, ExprVar.ResourceOverflow, ExprVar.NativeDefeatCount, ExprVar.NativePrimaryDefeated, ExprVar.NativeSpellHits, ExprVar.NativeImpactDamage]);
const phaseChildren: Record<string, readonly string[]> = {
  afterStrike: strikeResult,
  afterAttack: attackResult, afterAttempt: attackResult,
  afterChanged: statusChanges, afterDispel: statusChanges, afterHealing: healingResult, afterHealed: ['heal'],
  afterApplied: ['statusDuration'], afterOwnerDamaged: [ExprVar.HpDamage],
  afterHits: [ExprVar.ResolvedHits], resourceGainReactions: [ExprVar.ResourceOverflow],
  resolutionEffects: [ExprVar.NativeDefeatCount, ExprVar.NativePrimaryDefeated, ExprVar.NativeSpellHits, ExprVar.NativeImpactDamage],
};
const phaseHooks: Record<string, readonly string[]> = {
  afterStrike: hitEvent, afterHit: hitEvent, afterAction: [...actionResult, ExprVar.HpDamage], onStatusResolved: ['statusDuration'],
  afterDamage: [ExprVar.HpDamage], onBeHit: [ExprVar.HpDamage], onHpDamage: [ExprVar.HpDamage], afterHeal: ['heal'], onHealCalc: ['heal'],
};

export function validateSectExpressions(pack: unknown, issue: (path: (string | number)[], message: string) => void, learning = SECT_SKILL_LEARNING, statusIds?: ReadonlySet<string>) {
  const symbols = combatSymbols(pack, learning, statusIds);
  const declaredMemory = new Map<string, { lifetime: unknown; valueType: unknown }>();
  function walk(value: unknown, path: (string | number)[], formula = false, sampleNames?: ReadonlySet<string>, available: ReadonlySet<string> = new Set(), targetGroupNames?: ReadonlySet<string>) {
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
          if (phaseFields.has(name) && !available.has(name)) {
            if (name === ExprVar.ResolvedHits) throw new Error('有效打击段数只能在该段结算后读取：' + name);
            throw new Error('当前阶段无法读取 ' + name);
          }
          const fact = /^(actionFact|fact|initialFact|targetFact|targetFactFromSource)\.(.+)$/.exec(name);
          if (fact) {
            if (!(fact[1] === 'actionFact' ? symbols.actions : symbols.persistent).has(fact[2]))
              throw new Error('未声明的战斗事实：' + name);
            continue;
          }
          if (/^borrowedPassive\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/.test(name)) continue;
          if (/^(?:paidBarrier|sourceTag|allySchoolCount|allyTagCount|allyDistinctOtherTagCount)\.[a-z][a-zA-Z0-9_.]*$/.test(name)) continue;
          const ref = /^(?:known|knownSkillLevel|sourceSkillLevel|targetKnown|allyStandingPassiveCount|borrowedPassiveCount|uses)\.(.+)$/.exec(name);
          if (ref) {
            if (!symbols.skills.has(ref[1])) throw new Error('未知表达式引用：' + name);
            continue;
          }
          const resource = /^(resource|resourceMax|nativeResource|targetResource|originalResourceCost)\.(.+)$/.exec(name);
          if (resource) {
            if (!symbols.resources.has(resource[2])) throw new Error('未知资源引用：' + name);
            if (resource[1] === 'nativeResource' && !available.has(ExprVar.NativeSpellHits)) throw new Error('当前阶段无法读取 ' + name);
            continue;
          }
          const statusRef = /^(?:hasStatus|statusStacks|statusRounds|statusAge|targetStatusAge|targetStatusRounds|ownedTargetStatus|initialOwnedTargetStatus|ownedTargetStatusStacks|ownedTargetStatusRounds|ownedTargetStatusSkillLevel|ownedEnemyStatusCount|allyStatus|enemyStatus|targetStatusTickLevel)\.(.+)$/.exec(name);
          if (name.startsWith('targetBeforeRefresh.')) {
            if ((path.at(-1) !== 'applicationLevel' && !path.includes('appliedSnapshot')) || !ATTR_NAMES.some(attr => name === 'targetBeforeRefresh.' + attr))
              throw new Error('仅能在状态施加等级中读取刷新前属性：' + name);
            continue;
          }
          if (statusRef) {
            if (!symbols.statuses.has(statusRef[1]) && !symbols.kinds.has(statusRef[1])) throw new Error('未知状态引用：' + name);
            continue;
          }
          if (/^(?:effective|targetEffective)\./.test(name) && ATTR_NAMES.some(attr => name.endsWith('.' + attr))) continue;
          if (!allowedVariables.has(name)) throw new Error('未知表达式标识：' + name);
        }
        evalExpr(value, { source: expressionUnit, target: expressionUnit, skillLevel: 180, targets: 5 });
      } catch (error) { issue(path, String(error)); }
    } else if (Array.isArray(value)) value.forEach((child, i) => walk(child, [...path, i], false, sampleNames, available, targetGroupNames));
    else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      validateCombatReferences(record, path, symbols, issue);
      if (record.type === EffectType.ModifyFact) {
        const action = record.scope === 'action';
        const lifetime = record.lifetime ?? (action ? 'action' : 'battle');
        const valueType = record.valueType ?? 'number';
        const key = `${record.scope ?? 'unit'}:${record.key}`;
        if ((lifetime === 'action') !== action) issue([...path, 'lifetime'], '记忆期限与作用域不一致');
        if (typeof record.value === 'number' && ((valueType === 'integer' && !Number.isInteger(record.value)) ||
          (valueType === 'flag' && record.value !== 0 && record.value !== 1)))
          issue([...path, 'value'], '记忆值与声明类型不一致');
        if (record.mode !== 'clear') {
          const known = declaredMemory.get(key);
          if (known && (lifetime !== known.lifetime || valueType !== known.valueType))
            issue(path, '同一作用域的记忆槽声明冲突：' + String(record.key));
          else declaredMemory.set(key, { lifetime, valueType });
        }
      }
      const hookFacts = 'on' in value && typeof value.on === 'string' ? phaseHooks[value.on] : undefined;
      const sampling = 'type' in value && value.type === 'sampleCount';
      const grouping = 'type' in value && value.type === 'withTargets';
      const snapshots = new Set(Object.keys('snapshots' in value ? value.snapshots ?? {} : {}));
      const memberSnapshots = Object.keys('memberSnapshots' in value ? value.memberSnapshots ?? {} : {});
      for (const [key, child] of Object.entries(value)) {
        const parentKey = String(path.at(-1));
        const formula = key === 'value' && 'operation' in value && value.operation === 'setDescription' ? false :
          formulaFields.has(key) || ['formulaTargets', 'rankBy', 'resultPercent', 'magicAttackAdd',
            'defenseSubtract', 'maxPower', 'successCostHp', 'successCostMp'].includes(key) ||
          (key === 'stacks' && 'type' in value && value.type === 'modifyStatusStacks') ||
          ['attrMods', 'attrModsPerStack', 'chanceByClass', 'damageTakenSnapshot', 'snapshots', 'memberSnapshots', 'nameValues'].includes(parentKey);
        const names = sampling && key === 'effects' ? snapshots :
          sampling && key === 'snapshots' ? new Set<string>() : sampleNames;
        const groupNames = grouping && (key === 'effects' || key === 'beforeEffects') ? new Set([...targetGroupNames ?? [], ...snapshots, ...memberSnapshots]) :
          grouping && key === 'memberSnapshots' ? new Set([...targetGroupNames ?? [], ...snapshots]) : targetGroupNames;
        const facts = phaseChildren[key];
        const childFacts = hookFacts || facts ? new Set([...available, ...hookFacts ?? [], ...facts ?? []]) : available;
        walk(child, [...path, key], formula, names, childFacts, groupNames);
      }
    }
  }

  walk(pack, []);
  validateStatusReactionCycles(pack, issue);
}
