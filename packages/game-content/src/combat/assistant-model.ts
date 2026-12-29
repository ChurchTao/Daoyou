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
  specialty: z
    .string()
    .trim()
    .regex(/^[\p{Script=Han}]{4}$/u),
  summary: z.string().trim().min(1).max(80),
  role,
  profile: role,
  status: z.enum(['active', 'unlisted', 'disabled']),
  price: z.int().positive().max(1000000),
  earlyBehavior: z.string().trim().min(1).max(80).optional(),
  behavior: z.string().trim().min(1).max(80),
  activeSkillIds: z.array(activeId).min(2).max(4),
  passiveSkillIds: z.tuple([passiveId, passiveId]),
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

// 仅开放固定费用、按目标计费与足额气血比例费用。
const skillShape = combatSkillShape
  .pick({
    id: true,
    name: true,
    description: true,
    tags: true,
    targeting: true,
    cooldownRounds: true,
    requireFullHpCost: true,
    requireHpAboveRatio: true,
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
    targeting: combatSkillShape.shape.targeting.extend({
      maxHpRatio: z.number().min(0).max(1).optional(),
      excludeBarrier: z.boolean().optional(),
    }),
    costHp: z
      .union([z.int().nonnegative(), z.literal('floor(maxHp * 0.12)')])
      .optional(),
    costMp: z
      .union([
        z.int().nonnegative(),
        z.enum(['50 * targets', '100 * targets', '80 * targets']),
      ])
      .optional(),
    growth: z
      .strictObject({
        unlockLevel: z.union([z.literal(45), z.literal(65)]).optional(),
        // 从 2 个目标起，每多覆盖 1 个目标对应的直击系数。
        coefficients: z
          .array(z.number().positive().max(2))
          .min(1)
          .max(5)
          .optional(),
        minEnemies: z.int().min(2).max(6).optional(),
      })
      .optional(),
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
  growth: Record<string, NonNullable<z.infer<typeof skillShape>['growth']>>;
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
  const growth: Record<
    string,
    NonNullable<z.infer<typeof skillShape>['growth']>
  > = {};
  const definitions = pack.skills.map(
    ({ icon, growth: progression, ...skill }) => {
      const count = skill.targeting.count ?? 1;
      if (
        typeof count !== 'number' ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > (skill.targeting.side === 'enemy' ? 6 : 4)
      )
        throw new Error(`${skill.id} 助战目标上限无效`);
      if (typeof skill.costHp === 'string' && !skill.requireFullHpCost)
        throw new Error(`${skill.id} 必须足额支付气血`);
      if (progression) {
        const { coefficients, minEnemies } = progression;
        if (
          coefficients &&
          (skill.splash !== undefined ||
            coefficients.length !== count - 1 ||
            skill.effects[0]?.type !== 'strike')
        )
          throw new Error(`${skill.id} 威力档位无效`);
        if (
          minEnemies &&
          (skill.targeting.side !== 'enemy' || minEnemies > count)
        )
          throw new Error(`${skill.id} 群攻门槛无效`);
        growth[skill.id] = progression;
      }
      skillIcons[skill.id] = icon;
      return prepareBattleDefinition(skill);
    },
  );
  return {
    skillIcons,
    growth,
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
    unique(c.passiveSkillIds);
    unique(c.rules.map((r) => r.id));
    for (const id of [...c.activeSkillIds, ...c.passiveSkillIds])
      if (!ids.has(id)) throw new Error(`${c.id} 未声明技能 ${id}`);
  }
  return freezeDefinition({ ...roster, ...library });
}
