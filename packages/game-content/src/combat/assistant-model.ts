import {
  freezeDefinition,
  prepareBattleDefinition,
} from '@daoyou/combat-core/definitions';
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { ASSISTANT_ROLES, assistantId } from '@daoyou/game-domain/assistants';
import { AutoPlanV2Schema } from '@daoyou/game-domain/combat/auto';
import { z } from 'zod';
import { combatDefinitionsShape } from '../sects/asset-combat.js';
import { validateCombatExpressions } from '../sects/authoring-expressions.js';
import { combatSkillShape } from '../sects/combat-skill-shape.js';
import {
  statusReferences,
  visitCombatRecords,
} from '../sects/status-references.js';

/** 收集施加的状态及其后续状态，避免把无关构筑带入战局。 */
export function assistantStatusDefs(skills: SkillDef[], statuses: StatusDef[]) {
  const ids = statusReferences(skills);
  const byId = new Map(statuses.map((status) => [status.id, status]));
  // Set 迭代会访问途中追加的引用，已访问过的 ID 不会重新入队。
  for (const id of ids) statusReferences(byId.get(id), ids);
  return statuses.filter((status) => ids.has(status.id));
}

const activeId = z.string().regex(/^assistant\.skill\.[a-z][a-z0-9_]*$/);
const passiveId = z.string().regex(/^assistant\.passive\.[a-z][a-z0-9_]*$/);
const role = z.enum(ASSISTANT_ROLES);
const character = z.strictObject({
  id: assistantId.max(160),
  personId: z.string().regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().trim().min(1).max(20),
  avatarIcon: z.string().trim().min(1).max(64),
  identity: z.string().trim().min(1),
  biography: z.string().trim().min(1).max(500).optional(),
  role,
  profile: role,
  status: z.enum(['active', 'unlisted', 'disabled']),
  price: z.int().positive().max(1000000),
  behavior: z.string().trim().min(1).max(80),
  activeSkillIds: z.array(activeId).min(2).max(3),
  passiveSkillIds: z.tuple([passiveId]),
  rules: AutoPlanV2Schema.shape.character.shape.rules,
});
const rosterShape = z.strictObject({
  formatVersion: z.literal(2),
  revision: z.string().trim().min(1).max(64),
  weekly: z.strictObject({
    size: z.literal(8),
    pinned: z.array(assistantId),
    fallback: z.array(assistantId),
  }),
  characters: z.array(character).min(1),
});

function unique(ids: string[]) {
  const set = new Set(ids);
  if (set.size !== ids.length)
    throw new Error(
      `助战 ID 重复 ${ids.find((id, i) => ids.indexOf(id) !== i)}`,
    );
  return set;
}
function validateRoster({ characters, weekly }: z.infer<typeof rosterShape>) {
  unique(characters.map((c) => c.id));
  const { pinned, fallback, size } = weekly;
  unique(pinned);
  const pool = fallback.map((id) =>
    characters.find((c) => c.id === id && c.status === 'active'),
  );
  if (
    pool.length !== size ||
    pool.some((c) => !c) ||
    new Set(pool.map((c) => c?.personId)).size !== size ||
    pinned.some((id) => !fallback.includes(id)) ||
    ASSISTANT_ROLES.some((r) => !pool.some((c) => c?.role === r)) ||
    pool.filter((c) => c?.role === 'physical' || c?.role === 'magical').length <
      3
  )
    throw new Error('助战周免保底阵容无效');
}

// 只开放首版需要的内核字段。费用固定，效果仍使用原有表达式及其时机约束。
const skillShape = combatSkillShape
  .pick({
    id: true,
    name: true,
    description: true,
    tags: true,
    targeting: true,
    cooldownRounds: true,
    requireFullHpCost: true,
    initialCooldownRounds: true,
    sealBase: true,
    splash: true,
    effects: true,
    hooks: true,
    modifiers: true,
    resultModifiers: true,
    innate: true,
  })
  .extend({
    id: z.union([activeId, passiveId]),
    icon: z.string().trim().min(1).max(64).default('✨'),
    costHp: z.int().nonnegative().optional(),
    costMp: z.int().nonnegative().optional(),
  });
const libraryShape = combatDefinitionsShape.extend({
  skills: z.array(skillShape).min(1),
});
const effects = new Set([
  'strike',
  'heal',
  'revive',
  'applyBarrier',
  'applyStatus',
  'changeStatuses',
  'restoreHp',
  'restoreMp',
  'modifyStrike',
  'modifyHeal',
  'modifyBarrier',
  'modifyStatusDuration',
  'modifyStatusStacks',
  'dot',
]);
function validateSkill(skill: SkillDef) {
  const passive = skill.tags.includes('passive');
  if (
    passive !== passiveId.safeParse(skill.id).success ||
    skill.tags.includes('art')
  )
    throw new Error(`${skill.id} 技能标签错误`);
  if (!passive) {
    if (!skill.effects.length || skill.innate)
      throw new Error(`${skill.id} 主动技能配置无效`);
    return;
  }
  const hasEffect =
    skill.hooks?.some((h) => h.effects.length) ||
    skill.modifiers?.length ||
    skill.resultModifiers?.length ||
    Object.keys(skill.innate ?? {}).length;
  if (
    !hasEffect ||
    skill.effects.length ||
    skill.targeting.side !== 'self' ||
    skill.costMp ||
    skill.costHp
  )
    throw new Error(`${skill.id} 被动技能配置无效`);
}
function loadLibrary(input: unknown): {
  skills: SkillDef[];
  skillIcons: Record<string, string>;
  statuses: StatusDef[];
} {
  const pack = libraryShape.parse(input);
  const skills = unique(pack.skills.map((s) => s.id));
  const statuses = unique(pack.statuses.map((s) => s.id));
  const kinds = new Set(pack.statuses.map((s) => s.kind));
  pack.skills.forEach(validateSkill);
  const barriers = new Set<string>();
  function issue(path: (number | string)[], message: string): never {
    throw new Error(`助战库 ${path.join('.')} ${message}`);
  }
  visitCombatRecords(pack, (record, path) => {
    if (typeof record.type === 'string' && !effects.has(record.type))
      issue(path, `不支持的效果 ${record.type}`);
    if (record.type === 'applyBarrier' && typeof record.id === 'string')
      barriers.add(record.id);
    for (const key of [
      'school',
      'transferToOwnerOnDefeat',
      'commandPolicy',
      'requireOwnedPet',
      'sourceIsOwnedPet',
      'sourceHasStandingPet',
      'ownedPetAura',
      'ownedPetProtection',
      'grantSkills',
      'revokeSkillIds',
      'roundFactKey',
      'derivedSkillIds',
    ])
      if (key in record) issue(path, `不支持 ${key}`);
  });
  for (const status of pack.statuses) {
    if (!/^assistant\.status\.[a-z][a-z0-9_]*$/.test(status.id))
      throw new Error(`非法助战状态 ${status.id}`);
    const barrier = status.physicalGuard?.barrierId;
    if (barrier && !barriers.has(barrier))
      throw new Error(`${status.id} 未声明护盾 ${barrier}`);
  }
  validateCombatExpressions(
    combatDefinitionsShape,
    pack,
    issue,
    {
      skills,
      statuses,
      kinds,
      resources: new Set(),
      persistent: new Set(),
      actions: new Set(),
      queues: new Map(),
    },
    (name) => {
      if (
        /^(paidBarrier|borrowedPassive|borrowedPassiveCount|allySchoolCount)\./.test(
          name,
        )
      )
        throw new Error(`不支持的表达式 ${name}`);
    },
  );
  const skillIcons: Record<string, string> = {};
  const definitions = pack.skills.map(({ icon, ...skill }) => {
    skillIcons[skill.id] = icon;
    return prepareBattleDefinition(skill);
  });
  return {
    skillIcons,
    skills: definitions,
    statuses: pack.statuses.map(prepareBattleDefinition),
  };
}
export function loadAssistantModel(input: unknown, definitions: unknown) {
  const roster = rosterShape.parse(input);
  validateRoster(roster);
  const library = loadLibrary(definitions);
  const ids = new Set(library.skills.map((s) => s.id));
  for (const c of roster.characters) {
    unique(c.activeSkillIds);
    unique(c.rules.map((r) => r.id));
    for (const id of [...c.activeSkillIds, ...c.passiveSkillIds])
      if (!ids.has(id)) throw new Error(`${c.id} 未声明技能 ${id}`);
  }
  return freezeDefinition({ ...roster, ...library });
}
