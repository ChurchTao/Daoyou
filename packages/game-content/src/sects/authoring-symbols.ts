import { BUILTIN_SKILL_ID } from '@daoyou/combat-core/constants';
import { EffectType, HookName } from '@daoyou/combat-core/enums';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-domain/equipment';
import beasts from '../beasts/data/skills.json' with { type: 'json' };
import equipment from '../equipment/data/equipment-special.json' with { type: 'json' };
import bailu from './data/bailu-combat.json' with { type: 'json' };
import guanghan from './data/guanghan-combat.json' with { type: 'json' };
import guanghanPaths from './data/guanghan-paths.json' with { type: 'json' };
import daleiyin from './data/daleiyin-combat.json' with { type: 'json' };
import jiujie from './data/jiujie-combat.json' with { type: 'json' };
import lingxiao from './data/lingxiao-combat.json' with { type: 'json' };
import tianyan from './data/tianyan-combat.json' with { type: 'json' };
import wanqiao from './data/wanqiao-combat.json' with { type: 'json' };
import wuxiang from './data/wuxiang-combat.json' with { type: 'json' };
import xiaoyue from './data/xiaoyue-combat.json' with { type: 'json' };
import youdu from './data/youdu-combat.json' with { type: 'json' };
import bailuPaths from './data/bailu-paths.json' with { type: 'json' };
import daleiyinPaths from './data/daleiyin-paths.json' with { type: 'json' };
import jiujiePaths from './data/jiujie-paths.json' with { type: 'json' };
import lingxiaoPaths from './data/lingxiao-paths.json' with { type: 'json' };
import tianyanPaths from './data/tianyan-paths.json' with { type: 'json' };
import wanqiaoPaths from './data/wanqiao-paths.json' with { type: 'json' };
import wuxiangPaths from './data/wuxiang-paths.json' with { type: 'json' };
import xiaoyuePaths from './data/xiaoyue-paths.json' with { type: 'json' };
import youduPaths from './data/youdu-paths.json' with { type: 'json' };
import { SECT_METHODS } from './method-pack.js';
import type { SECT_SKILL_LEARNING } from './skill-learning.js';
import { statusIdsIn, statusKindsIn, visitCombatRecords } from './status-references.js';

export type ContentPath = (string | number)[];
export type ContentIssue = (path: ContentPath, message: string) => void;
type Section = Record<string, unknown>;

function section(value: unknown): Section | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Section : undefined;
}

function records(value: unknown): Section[] {
  return Array.isArray(value) ? value.map(section).filter(entry => entry !== undefined) : [];
}

const combatPacks = [bailu, daleiyin, guanghan, jiujie, lingxiao, tianyan, wanqiao, wuxiang, xiaoyue, youdu];
const pathPacks = [bailuPaths, daleiyinPaths, guanghanPaths, jiujiePaths, lingxiaoPaths, tianyanPaths, wanqiaoPaths, wuxiangPaths, xiaoyuePaths, youduPaths];
const assetSkills = [...Object.values(BUILTIN_SKILL_ID), ...beasts.skills.map(skill => skill.id), ...equipment.arts.map(art => art.skillId)];
const assetStatuses = [...records(beasts.statuses), ...equipment.arts.flatMap(art => records(art.statuses))];
const assetStatusIds = assetStatuses.flatMap(status => typeof status.id === 'string' ? [status.id] : []);
const assetStatusKinds = assetStatuses.flatMap(status => typeof status.kind === 'string' ? [status.kind] : []);
const declaredFacts = new Set([
  'isBeast', 'isCharacter', 'strength', 'magic', 'defenseTraining',
  'spiritPoints', 'lingyaoMagicAtk', 'metalWindThunderEquipmentCount', 'thunderMethodLevel',
  'beltMaxHp', 'beltPhysicalDef', 'weaponDamage', 'weaponXuanfengLevel', 'weaponXuanfengAttack',
  'metalFireWindEquipmentCount', 'woodEquipmentCount', 'fireEquipmentCount', 'changshengMaxHp',
]);
const actionFacts = new Set<string>();
const knownQueues = new Map<string, ReadonlySet<string>>();

function queuesIn(data: Section): Section[] {
  return records(data.resourceQueues);
}

function queueMembers(queue: Section): ReadonlySet<string> {
  return new Set(Array.isArray(queue.resourceIds) ? queue.resourceIds.filter(id => typeof id === 'string') : []);
}

function collectFacts(data: Section, actions: Set<string>, persistent: Set<string>): void {
  if (data.type === EffectType.ModifyFact && data.mode !== 'clear' && typeof data.key === 'string')
    (data.scope === 'action' ? actions : persistent).add(data.key);
  if (data.type === EffectType.InvokeSkill)
    for (const key of Object.keys(section(data.initialActionFacts) ?? {})) actions.add(key);
  for (const key of ['roundFactKey', 'gainCounter'])
    if (typeof data[key] === 'string') persistent.add(data[key]);
}

for (const pack of [...combatPacks, ...pathPacks]) visitCombatRecords(pack, data => {
  collectFacts(data, actionFacts, declaredFacts);
  for (const queue of queuesIn(data))
    if (typeof queue.id === 'string') knownQueues.set(queue.id, queueMembers(queue));
});

export function combatSymbols(pack: unknown, learning: typeof SECT_SKILL_LEARNING, extraStatuses?: ReadonlySet<string>, school?: string) {
  const skills = new Set([...assetSkills, ...Object.keys(learning.skills)]);
  const statuses = new Set([...assetStatusIds, ...extraStatuses ?? []]);
  const kinds = new Set([...assetStatusKinds, ...extraStatuses ?? []]);
  const resources = new Set<string>([DAO_RAGE_RESOURCE_ID]);
  const actions = new Set(actionFacts);
  const persistent = new Set(declaredFacts);
  const methods = Object.entries(SECT_METHODS).find(([id]) => id === school)?.[1] ?? [];
  for (const method of methods) if (method.levelFact) persistent.add(method.levelFact);
  const queues = new Map(knownQueues);
  for (const root of [...combatPacks, pack]) {
    const data = section(root);
    for (const status of [...records(data?.statuses), ...records(data?.statusDefs)]) {
      if (typeof status.id === 'string') statuses.add(status.id);
      if (typeof status.kind === 'string') kinds.add(status.kind);
    }
    for (const resource of records(data?.resources))
      if (typeof resource.id === 'string') resources.add(resource.id);
  }
  for (const skill of records(section(pack)?.skills))
    if (typeof skill.id === 'string') skills.add(skill.id);
  visitCombatRecords(pack, data => {
    collectFacts(data, actions, persistent);
    for (const queue of queuesIn(data))
      if (typeof queue.id === 'string') queues.set(queue.id, queueMembers(queue));
  });
  return { skills, statuses, kinds, resources, actions, persistent, queues };
}

const references = {
  skills: ['skillId', 'poolSkillId', 'applierPassive', 'transferToOwnerOnDefeat', 'skillIds', 'excludeSkillIds', 'targetSkillIds', 'targetAbsentSkillIds',
    'grantSkills', 'revokeSkillIds', 'baseSkillIds'],
  resources: ['resourceId', 'resourceIds'],
} as const;

const labels = { skills: '技能', resources: '资源' } as const;

export function validateCombatReferences(data: Section, path: ContentPath, symbols: ReturnType<typeof combatSymbols>, issue: ContentIssue): void {
  statusIdsIn(data, path, (id, location) => {
    if (!symbols.statuses.has(id)) issue(location, '状态引用不存在：' + id);
  });
  statusKindsIn(data, path, (kind, location) => {
    if (!symbols.kinds.has(kind)) issue(location, '状态类型引用不存在：' + kind);
  });
  for (const kind of ['skills', 'resources'] as const) {
    for (const field of references[kind]) {
      const value = data[field];
      const check = (id: unknown, location: ContentPath) => {
        if (typeof id === 'string' && !symbols[kind].has(id)) issue(location, labels[kind] + '引用不存在：' + id);
      };
      if (Array.isArray(value)) value.forEach((id, index) => check(id, [...path, field, index]));
      else check(value, [...path, field]);
    }
  }
  for (const key of ['queueId', 'sourceQueueHasSpace']) {
    const id = data[key];
    if (typeof id !== 'string') continue;
    const members = symbols.queues.get(id);
    if (!members) issue([...path, key], '队列引用不存在：' + id);
    else if (key === 'queueId' && typeof data.resourceId === 'string' && !members.has(data.resourceId))
      issue([...path, 'resourceId'], '队列操作引用非成员资源：' + data.resourceId);
  }
  for (const queue of queuesIn(data)) {
    const members = queueMembers(queue);
    if (Array.isArray(queue.resourceIds) && members.size !== queue.resourceIds.length)
      issue([...path, 'resourceQueues'], '队列成员重复：' + queue.id);
    for (const reaction of records(queue.onEject))
      if (typeof reaction.resourceId === 'string' && !members.has(reaction.resourceId))
        issue([...path, 'resourceQueues'], '溢出响应引用非成员资源：' + reaction.resourceId);
  }
}

/** Reject immediate self-response cycles with purely static status gates. */
export function validateStatusReactionCycles(pack: unknown, issue: ContentIssue): void {
  const edges = new Map<string, Set<string>>();
  const rules: { source: string; target: string; path: ContentPath }[] = [];
  const wildcard = '*';
  visitCombatRecords(pack, (hook, path) => {
    if (hook.on !== HookName.OnStatusResolved || hook.aim !== 'self' || !hook.targetIsSelf ||
        hook.sourceIsEnemy || hook.timing || hook.effectSource) return;
    const when = section(hook.when);
    if (when && Object.keys(when).some(key => key !== 'resolvedStatusIds' && key !== 'statusResults')) return;
    if (Array.isArray(when?.statusResults) && !when.statusResults.includes('applied')) return;
    const inputs = Array.isArray(when?.resolvedStatusIds) ? when.resolvedStatusIds as string[] : [wildcard];
    for (const [index, effect] of records(hook.effects).entries()) {
      if (effect.type !== EffectType.ApplyStatus || effect.when || effect.roundFactKey ||
          effect.targeting || typeof effect.statusId !== 'string') continue;
      for (const source of inputs) {
        const targets = edges.get(source) ?? new Set<string>();
        targets.add(effect.statusId);
        edges.set(source, targets);
        rules.push({ source, target: effect.statusId, path: [...path, 'effects', index, 'statusId'] });
      }
    }
  });
  const reaches = (node: string, goal: string, seen: Set<string>): boolean => {
    if (node === goal) return true;
    if (seen.has(node)) return false;
    seen.add(node);
    return [...edges.get(node) ?? [], ...edges.get(wildcard) ?? []].some(next => reaches(next, goal, seen));
  };
  for (const rule of rules)
    if (rule.source === wildcard || reaches(rule.target, rule.source, new Set())) issue(rule.path, '状态响应循环：' + rule.target);
}
