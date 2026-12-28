import { isActiveAttackSkill } from '@daoyou/combat-core';
import type {
  SkillDef,
  SkillEffect,
  StatusDef,
} from '@daoyou/combat-core/types';
import { JIUJIE_SKILL_ID } from '@daoyou/game-content/sects/jiujie';
import type {
  AutoPlanV2,
  AutoPredicateV2,
  AutoRuleV2,
  AutoScopeV2,
  AutoStatusV2,
  AutoTargetV2,
} from '@daoyou/game-domain/combat/auto';

// Only effects on the selected group. A skill's secondary heal or self-purge
// must not turn every selected enemy into a recovery/cleanse candidate.
export function selectedEffects(skill: SkillDef): SkillEffect[] {
  return skill.effects
    .flatMap((e): SkillEffect[] =>
      e.type === 'withTargets' && !e.targeting ? e.effects : [e],
    )
    .filter(
      (e) =>
        !e.targeting &&
        !('self' in e && e.self && skill.targeting.side !== 'self'),
    );
}
export function autoSkillV2(skill: SkillDef) {
  const t = skill.targeting,
    mode = t.mode ?? 'explicit';
  const effects = selectedEffects(skill);
  const manual = t.side !== 'self' && (mode === 'fill' || mode === 'explicit');
  return {
    id: skill.id,
    name: skill.name,
    side: t.side,
    mode,
    manual,
    maxSelected: manual
      ? (t.maxSelected ??
        (mode === 'fill'
          ? 1
          : typeof t.count === 'number'
            ? t.count
            : t.count === undefined
              ? 1
              : undefined))
      : 0,
    kinds: t.requireOwnedPet
      ? ['pet']
      : t.requireKind
        ? [t.requireKind]
        : t.requireKinds,
    excludeSelf: !!t.excludeSelf,
    ownedPet: !!t.requireOwnedPet,
    downed: !!t.includeDowned,
    dead: !!t.includeDead,
    standing: !t.onlyDowned && t.recoveryTarget !== 'reviveNow',
    spell: skill.tags.includes('spell') && isActiveAttackSkill(skill),
    // 灵罡护体、灵息激发等灵兽自身增益只标记了施法类型。
    support:
      skill.tags.includes('support') ||
      (t.side === 'self' &&
        effects.some((e) => e.type === 'applyStatus') &&
        !isActiveAttackSkill(skill)),
    heal: effects.some(
      (e) =>
        e.type === 'heal' ||
        e.type === 'restoreHp' ||
        (e.type === 'revive' && e.standingHeal !== undefined),
    ),
    revive: effects.some((e) => e.type === 'revive'),
    changeStatuses: effects.some(
      (e) => e.type === 'changeStatuses' && e.change?.operation !== 'copy',
    ),
  };
}
export type AutoCatalogV2 = {
  actor: 'character' | 'common' | 'beast';
  skills: ReturnType<typeof autoSkillV2>[];
  resources: string[];
  statuses: Pick<StatusDef, 'id' | 'kind' | 'name'>[];
};
/** Caller supplies projected, learned actions and only player-visible status choices. */
export function autoCatalogV2(
  actor: AutoCatalogV2['actor'],
  skills: readonly SkillDef[],
  resources: readonly string[],
  statuses: readonly StatusDef[],
): AutoCatalogV2 {
  return {
    actor,
    skills:
      actor === 'common'
        ? []
        : skills
            .filter((s) => !s.capture && !s.tags.includes('passive'))
            .map(autoSkillV2),
    resources: [...resources],
    statuses: statuses.map(({ id, kind, name }) => ({ id, kind, name })),
  };
}
export type AutoIssueV2 = { path: string; message: string };
type Policy = AutoPlanV2['character'] | AutoPlanV2['beasts']['common'];
/** Cross-field and content checks also apply to fallback attacks. */
export function validateAutoPolicyV2(
  policy: Policy,
  catalog: AutoCatalogV2,
  skillNames?: ReadonlyMap<string, string>,
): AutoIssueV2[] {
  const issues: AutoIssueV2[] = [];
  const player = catalog.actor === 'character';
  const skills = new Map(catalog.skills.map((skill) => [skill.id, skill]));
  const fail = (path: string, message: string) =>
    issues.push({ path, message });
  if (
    policy.mode !== 'custom' &&
    player !== ['sect', 'customFirst'].includes(policy.mode)
  )
    fail('mode', '主体与战术模式不匹配');
  function checkSkill(id: string, path: string) {
    const skill = skills.get(id);
    if (!skill) fail(path, `不可用技能「${skillNames?.get(id) ?? id}」`);
    return skill;
  }
  for (const id of Object.keys(policy.permissions))
    checkSkill(id, `permissions.${id}`);
  function checkRelation(rel: AutoScopeV2['relation'], path: string) {
    if ((rel === 'owner' && player) || (rel === 'ownPet' && !player))
      fail(path, '该主体不能使用此关系');
  }
  function checkStatus(ref: AutoStatusV2, path: string) {
    if (
      ref.by !== 'category' &&
      !catalog.statuses.some((s) =>
        ref.by === 'id' ? s.id === ref.statusId : s.kind === ref.kind,
      )
    )
      fail(path, `不可用状态「${ref.by === 'id' ? ref.statusId : ref.kind}」`);
  }
  function checkGroup(
    scope: AutoScopeV2,
    where: AutoPredicateV2[],
    path: string,
  ) {
    checkRelation(scope.relation, path + '.scope');
    if (scope.relation === 'enemy' && scope.life === 'waiting')
      fail(path + '.scope', '不可读取敌方等待复生信息');
    const fixed =
      scope.relation === 'owner'
        ? 'player'
        : scope.relation === 'ownPet'
          ? 'pet'
          : scope.relation === 'self'
            ? player
              ? 'player'
              : 'pet'
            : undefined;
    if (
      fixed &&
      scope.kind !== 'any' &&
      (scope.kind === 'nonPet' ? fixed === 'pet' : scope.kind !== fixed)
    )
      fail(path + '.scope', '对象与单位类型冲突');
    where.forEach((p, i) => {
      const at = `${path}.where[${i}]`;
      if ('status' in p) {
        checkStatus(p.status, at);
        if (p.source) checkRelation(p.source, at);
      }
      if (
        p.type === 'status' &&
        p.eligibleFor &&
        !checkSkill(p.eligibleFor, at)?.changeStatuses
      )
        fail(at, '无法用此技能筛选状态');
      if (p.type === 'resource' && !catalog.resources.includes(p.resourceId))
        fail(at, `未知资源「${p.resourceId}」`);
      if (
        p.type === 'eligibleStatuses' &&
        !checkSkill(p.skillId, at)?.changeStatuses
      )
        fail(at, '该技能无法处理目标状态');
      if (
        scope.relation === 'enemy' &&
        ['hp', 'mp', 'healingBlocked'].includes(p.type)
      )
        fail(at, '不可读取敌方私有属性');
    });
  }
  function checkTarget(
    action: AutoRuleV2['action'],
    target: AutoTargetV2,
    path: string,
  ) {
    const skill =
      action.type === 'skill' ? skills.get(action.skillId) : undefined;
    const { scope, order, where } = target;
    checkGroup(scope, where, path);
    if (
      target.reserveForRevive &&
      (!skill || !checkSkill(target.reserveForRevive, path)?.revive)
    )
      fail(path, '法力预留须指定复活技能');
    const side =
      skill?.side ??
      (action.type === 'attack' ||
      (action.type === 'category' && action.category === 'spell')
        ? 'enemy'
        : 'ally');
    if (
      (skill && !skill.manual) ||
      (action.type === 'category' && action.category !== 'spell')
    )
      fail(path, '此行动不支持指定目标');
    if (side !== 'any' && (side === 'enemy') !== (scope.relation === 'enemy'))
      fail(path + '.scope', '行动与目标阵营冲突');
    if (
      scope.relation === 'self' &&
      (action.type === 'protect' || skill?.excludeSelf)
    )
      fail(path + '.scope', '不可选择自己');
    if (
      skill?.kinds &&
      scope.kind !== 'any' &&
      !skill.kinds.some((k) =>
        scope.kind === 'nonPet' ? k !== 'pet' : scope.kind === k,
      )
    )
      fail(path + '.scope', '目标类型不符合技能要求');
    if (
      (scope.life === 'standing' && skill && !skill.standing) ||
      (scope.life === 'downed' && !skill?.downed) ||
      (scope.life === 'dead' && !skill?.dead) ||
      (scope.life === 'waiting' && !skill?.dead && !skill?.downed)
    )
      fail(path + '.scope', '目标生命状态不符合行动要求');
    order.forEach((k, i) => {
      const at = `${path}.order[${i}]`;
      if ('status' in k) {
        checkStatus(k.status, at);
        if (k.source) checkRelation(k.source, at);
      }
      if (k.key === 'relationFirst') checkRelation(k.relation, at);
      if (
        k.key === 'eligibleStatuses' &&
        !checkSkill(k.skillId, at)?.changeStatuses
      )
        fail(at, '无法按此技能可处理状态数排序');
    });
  }
  policy.rules.forEach((rule, i) => {
    const path = `rules[${i}]`,
      action = rule.action;
    if (
      (action.type === 'category' && player) ||
      (action.type === 'summonNext' && !player)
    )
      fail(path + '.action', '主体不支持该行动');
    if (action.type === 'skill') {
      checkSkill(action.skillId, path + '.action');
      if (rule.enabled && policy.permissions[action.skillId] === 'forbidden')
        fail(path + '.action', '技能已禁止自动使用');
    }
    if (rule.target) checkTarget(action, rule.target, path + '.target');
    if ('any' in rule.when)
      rule.when.any.forEach((group, g) =>
        group.all.forEach((c, j) => {
          const at = `${path}.when.any[${g}].all[${j}]`;
          if (c.type === 'canSummon' && !player) fail(at, '仅人物可补召');
          if ('skillId' in c) checkSkill(c.skillId, at);
          if (c.type === 'reserveMp' && c.afterSkillId)
            checkSkill(c.afterSkillId, at);
          if (c.type === 'units') {
            checkGroup(c.scope, c.where, at);
            const e = c.eligible;
            if (e && 'skillId' in e) {
              const skill = checkSkill(e.skillId, at);
              if (skill && e.type !== 'skill' && !skill[e.type])
                fail(at, '技能不支持该效果判断');
            }
          }
        }),
      );
  });
  if (policy.fallback.type === 'attack' && policy.fallback.target)
    checkTarget(policy.fallback, policy.fallback.target, 'fallback.target');
  return issues;
}

export function clarityRule(
  catalog: AutoCatalogV2,
  id: string,
): AutoRuleV2 | undefined {
  const skillId = JIUJIE_SKILL_ID.ClarityRite;
  if (!catalog.skills.some((s) => s.id === skillId && s.changeStatuses)) return;
  return {
    id,
    enabled: true,
    title: '宁心诀解封',
    when: { always: true },
    action: { type: 'skill', skillId },
    target: {
      scope: { relation: 'ally', kind: 'any', life: 'standing' },
      where: [
        {
          type: 'status',
          status: { by: 'category', category: 'seal' },
          present: true,
          eligibleFor: skillId,
        },
      ],
      order: [],
    },
  };
}
