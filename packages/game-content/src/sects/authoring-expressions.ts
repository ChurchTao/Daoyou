import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { expressionReferences, requiresResultPhase, resultFieldsAt } from '@daoyou/combat-core/expr';
import { EffectType, ExprVar } from '@daoyou/combat-core/enums';
import type { z } from 'zod';
import { visitCombatExpressions, type ExpressionScopeEdge } from './combat-expression-schema.js';
import { combatSymbols, validateCombatReferences, validateStatusReactionCycles } from './authoring-symbols.js';
import { SECT_SKILL_LEARNING } from './skill-learning.js';
import { visitCombatRecords } from './status-references.js';

const allowedVariables = new Set<string>([
  'targetIsNpc', 'targetSpellDamageTaken', 'statusApplied', 'targetUntargetable', 'entryRound', 'spellActionsSinceEntry', 'allyPetSkillUnused',
  ...ATTR_NAMES, ...Object.values(ExprVar).filter(name => !requiresResultPhase(name)), 'resource.combat.resource.rage', 'targetResource.combat.resource.rage', 'allyStandingPlayers', 'allyStandingPets', 'ownStandingPet', 'ownPetHp', 'ownPetMaxHp', 'healBase', 'actionTargetCount', 'actionTargetIndex', 'injuredAllyCount',
  ...ATTR_NAMES.flatMap(attr => ['source.' + attr, 'target.' + attr, 'primaryTarget.' + attr, 'initialSource.' + attr]), 'enemyCount', 'source.level', 'target.level', 'originalResourceCost', 'round', 'roundHpDamage', 'roundHpLoss', 'enemyDownedPlayers', 'allyDownedPlayers', 'allyMaxMagicAtk', 'actionKillsTarget', 'targetDeployedPets', 'enemyPlayers', 'targetIsPet', 'targetIsPlayer', 'targetIsSelf', 'target.wound', 'normalTarget', 'enemyPlayerCount', 'guardUsedThisRound', 'targetGuardUsedThisRound', 'combatEnded', 'reviveBlocked', 'targetDelayedRevival', 'targetSpellAttackedBySourceThisRound', 'targetSpellHitBySourceThisRound', 'wound', 'removedStatusRounds', 'removedStatusSkillLevel', 'lastDirectPhysicalKillRound', 'actionInitialSpeed',
]);

type Scope = {
  available: ReadonlySet<string>;
  beforeRefresh?: boolean;
  sampleNames?: ReadonlySet<string>;
  targetGroupNames?: ReadonlySet<string>;
};

function keys(value: unknown): string[] {
  return value && typeof value === 'object' ? Object.keys(value) : [];
}

function extendScope(scope: Scope, edge: ExpressionScopeEdge, owner?: Record<string, unknown>): Scope {
  if ('beforeRefresh' in edge) return { ...scope, beforeRefresh: true };
  if ('capture' in edge) {
    const snapshots = keys(owner?.snapshots);
    if (edge.capture === 'sample' || edge.capture === 'sampleSnapshot')
      return { ...scope, sampleNames: new Set(edge.capture === 'sample' ? snapshots : []) };
    const members = edge.capture === 'targets' ? keys(owner?.memberSnapshots) : [];
    return { ...scope, targetGroupNames: new Set([...scope.targetGroupNames ?? [], ...snapshots, ...members]) };
  }
  const fields = 'hook' in edge ? resultFieldsAt(String(owner?.on), true) : resultFieldsAt(edge.result);
  return fields.length ? { ...scope, available: new Set([...scope.available, ...fields]) } : scope;
}

export function validateSectExpressions(shape: z.ZodType, pack: unknown, issue: (path: (string | number)[], message: string) => void,
  learning = SECT_SKILL_LEARNING, statusIds?: ReadonlySet<string>, school?: string) {
  validateCombatExpressions(shape, pack, issue, combatSymbols(pack, learning, statusIds, school));
}

export function validateCombatExpressions(shape: z.ZodType, pack: unknown,
  issue: (path: (string | number)[], message: string) => void, symbols: ReturnType<typeof combatSymbols>,
  checkReference?: (name: string) => void) {
  const declaredMemory = new Map<string, { lifetime: unknown; valueType: unknown }>();
  visitCombatRecords(pack, (record, path) => {
    validateCombatReferences(record, path, symbols, issue);
    if (record.type !== EffectType.ModifyFact) return;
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
  });

  visitCombatExpressions<Scope>(shape, pack, { available: new Set() }, extendScope, (value, path, scope) => {
    try {
      for (const name of expressionReferences(value)) {
        validateReference(name, scope, symbols);
        checkReference?.(name);
      }
    } catch (error) { issue(path, String(error)); }
  });
  validateStatusReactionCycles(pack, issue);
}

function validateReference(name: string, { available, sampleNames, targetGroupNames, beforeRefresh }: Scope,
  symbols: ReturnType<typeof combatSymbols>) {
  if (name === ExprVar.SampleCount || name === ExprVar.SampleTotal) {
    if (!sampleNames) throw new Error('抽样结果只能在对应效果内读取：' + name);
    return;
  }
  if (name.startsWith('sampleValue.')) {
    if (!sampleNames?.has(name.slice('sampleValue.'.length))) throw new Error('未知抽样快照引用：' + name);
    return;
  }
  if (name === 'targetGroupIndex') {
    if (!targetGroupNames) throw new Error('目标组席位只能在对应效果内读取');
    return;
  }
  if (name.startsWith('targetGroupValue.')) {
    if (!targetGroupNames?.has(name.slice('targetGroupValue.'.length))) throw new Error('未知目标组快照引用：' + name);
    return;
  }
  if (requiresResultPhase(name)) {
    if (available.has(name)) return;
    if (name === ExprVar.ResolvedHits) throw new Error('有效打击段数只能在该段结算后读取：' + name);
    throw new Error('当前阶段无法读取 ' + name);
  }
  const fact = /^(actionFact|fact|initialFact|targetFact|targetFactFromSource)\.(.+)$/.exec(name);
  if (fact) {
    if (!(fact[1] === 'actionFact' ? symbols.actions : symbols.persistent).has(fact[2]))
      throw new Error('未声明的战斗事实：' + name);
    return;
  }
  if (/^borrowedPassive\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/.test(name)) return;
  if (/^(?:paidBarrier|sourceTag|allySchoolCount|allyTagCount|allyDistinctOtherTagCount)\.[a-z][a-zA-Z0-9_.]*$/.test(name)) return;
  const ref = /^(?:known|knownSkillLevel|sourceSkillLevel|targetKnown|allyStandingPassiveCount|borrowedPassiveCount|uses)\.(.+)$/.exec(name);
  if (ref) {
    if (!symbols.skills.has(ref[1])) throw new Error('未知表达式引用：' + name);
    return;
  }
  const resource = /^(resource|resourceMax|nativeResource|targetResource|originalResourceCost)\.(.+)$/.exec(name);
  if (resource) {
    if (!symbols.resources.has(resource[2])) throw new Error('未知资源引用：' + name);
    if (resource[1] === 'nativeResource' && !available.has(ExprVar.NativeSpellHits)) throw new Error('当前阶段无法读取 ' + name);
    return;
  }
  const statusRef = /^(?:hasStatus|statusStacks|statusRounds|statusAge|targetStatusAge|targetStatusRounds|ownedTargetStatus|initialOwnedTargetStatus|ownedTargetStatusStacks|ownedTargetStatusRounds|ownedTargetStatusSkillLevel|ownedEnemyStatusCount|allyStatus|enemyStatus|targetStatusTickLevel)\.(.+)$/.exec(name);
  if (name.startsWith('targetBeforeRefresh.')) {
    if (!beforeRefresh || !ATTR_NAMES.some(attr => name === 'targetBeforeRefresh.' + attr))
      throw new Error('仅能在状态施加等级中读取刷新前属性：' + name);
    return;
  }
  if (statusRef) {
    if (!symbols.statuses.has(statusRef[1]) && !symbols.kinds.has(statusRef[1])) throw new Error('未知状态引用：' + name);
    return;
  }
  if (/^(?:effective|targetEffective)\./.test(name) && ATTR_NAMES.some(attr => name.endsWith('.' + attr))) return;
  if (!allowedVariables.has(name)) throw new Error('未知表达式标识：' + name);
}
