import type {
  SkillDef,
  SkillEffect,
  StatusDef,
} from '@daoyou/combat-core/types';
import {
  enemyPackSchema,
  type EnemyCatalog,
  type EnemyTactics,
} from '@daoyou/game-domain/combat/enemies';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';

function appliedStatuses(effects: readonly SkillEffect[]): string[] {
  return effects.flatMap((effect) => {
    if (effect.type === 'applyStatus') return [effect.statusId];
    if (effect.type === 'randomBranch') {
      return [
        ...appliedStatuses(effect.successEffects),
        ...appliedStatuses(effect.failureEffects),
      ];
    }
    return [];
  });
}

function grantedStatuses(skill: SkillDef): string[] {
  return [
    ...appliedStatuses(skill.effects),
    ...appliedStatuses(skill.successEffects ?? []),
    ...appliedStatuses(skill.preparation?.effects ?? []),
    ...(skill.hooks ?? []).flatMap(({ effects }) => appliedStatuses(effects)),
    ...(skill.recoveryStatusId ? [skill.recoveryStatusId] : []),
  ];
}

export function loadEnemyCatalog(
  input: unknown,
  definitions: { skills: readonly SkillDef[]; statuses: readonly StatusDef[] },
  file = '敌人内容',
): EnemyCatalog {
  const result = enemyPackSchema.safeParse(input);
  if (!result.success) {
    throw new Error(formatContentPackErrors(file, input, result.error.issues));
  }
  const pack = result.data;
  function registry<T extends { id: string }>(
    entries: readonly T[],
    label: string,
  ) {
    const map = new Map<string, T>();
    for (const entry of entries) {
      if (map.has(entry.id))
        throw new Error(`${file}: ${label}重复 ${entry.id}`);
      map.set(entry.id, entry);
    }
    return map;
  }
  const kits = registry(pack.kits, '技能包');
  const skillDefs = registry(definitions.skills, '技能');
  const statusDefs = registry(definitions.statuses, '状态');
  registry([...pack.templates, ...(pack.characters ?? [])], '单位定义');

  function check(valid: unknown, path: string, detail: string) {
    if (!valid) throw new Error(`${file}: ${path}: ${detail}`);
  }
  function kitRefs(refs: readonly string[], path: string) {
    for (const ref of refs) check(kits.has(ref), path, `未知技能包 ${ref}`);
  }
  function traitRefs(refs: readonly string[], path: string) {
    for (const ref of refs) {
      check(
        Object.hasOwn(pack.statTraits ?? {}, ref),
        path,
        `未知面板特色 ${ref}`,
      );
    }
  }
  function baseStats(
    base: {
      maxHp?: number;
      speed?: number;
      physicalAtk?: number;
      physicalDef?: number;
    },
    path: string,
  ) {
    check(
      (base.maxHp ?? 0) >= 1 &&
        base.speed !== undefined &&
        base.physicalAtk !== undefined &&
        base.physicalDef !== undefined,
      path,
      '基础面板需要气血上限、速度、物攻和物防',
    );
  }

  for (const [id, profile] of Object.entries(pack.statProfiles ?? {})) {
    baseStats(profile.base, `statProfiles.${id}`);
  }
  for (const [id, profile] of Object.entries(pack.trainingProfiles ?? {})) {
    check(
      Object.hasOwn(pack.trainingCurves ?? {}, profile.curve),
      `trainingProfiles.${id}`,
      `未知修炼曲线 ${profile.curve}`,
    );
  }
  for (const [id, rank] of Object.entries(pack.ranks ?? {})) {
    if (rank.trainingProfile)
      check(
        Object.hasOwn(pack.trainingProfiles ?? {}, rank.trainingProfile),
        `ranks.${id}`,
        `未知修炼档位 ${rank.trainingProfile}`,
      );
  }
  const kitStatusIds = new Map<string, readonly string[]>();
  for (const entry of pack.kits) {
    const path = `kits.${entry.id}`;
    for (const ref of entry.passives ?? []) {
      check(
        skillDefs.get(ref)?.tags.includes('passive'),
        path,
        `未知被动 ${ref}`,
      );
    }
    const statuses = new Set(entry.statuses ?? []);
    const refs = [
      ...(entry.passives ?? []),
      ...(entry.actions ?? []).flatMap(({ skill }) => (skill ? [skill] : [])),
    ];
    for (const ref of refs) {
      const skill = skillDefs.get(ref);
      if (skill)
        for (const status of grantedStatuses(skill)) statuses.add(status);
    }
    for (const status of statuses) {
      const definition = statusDefs.get(status);
      check(definition, path, `未知状态 ${status}`);
      if (definition?.onExpire) statuses.add(definition.onExpire.statusId);
    }
    kitStatusIds.set(entry.id, [...statuses]);
    for (const [index, action] of (entry.actions ?? []).entries()) {
      const actionPath = `${path}.actions.${index}`;
      if (action.skill) {
        const skill = skillDefs.get(action.skill);
        check(
          skill && !skill.tags.includes('passive'),
          actionPath,
          `未知主动技能 ${action.skill}`,
        );
        // A self-cast plan can also select the caster for an ally-targeted skill.
        check(
          skill?.targeting.side === action.target.side ||
            (skill?.targeting.side === 'ally' && action.target.side === 'self'),
          actionPath,
          '技能和行动的目标侧不匹配',
        );
        const limit = skill?.targeting.count ?? 1;
        check(
          typeof limit !== 'number' || (action.target.count ?? 1) <= limit,
          actionPath,
          '行动选取数超出技能上限',
        );
      }
      for (const status of [
        action.selfHas,
        action.selfLacks,
        action.target.withoutStatus,
        ...(action.target.anyStatus ?? []),
      ]) {
        if (status)
          check(statusDefs.has(status), actionPath, `未知状态 ${status}`);
      }
    }
  }
  for (const entry of pack.templates) {
    const path = `templates.${entry.id}`;
    if (entry.trainingProfile)
      check(
        Object.hasOwn(pack.trainingProfiles ?? {}, entry.trainingProfile),
        path,
        `未知修炼档位 ${entry.trainingProfile}`,
      );
    if (typeof entry.stats === 'string') {
      check(
        Object.hasOwn(pack.statProfiles ?? {}, entry.stats),
        path,
        `未知面板 ${entry.stats}`,
      );
    } else baseStats(entry.stats.base, path);
    for (const [rank, loadout] of [
      [undefined, entry.loadout] as const,
      ...Object.entries(entry.rankLoadouts ?? {}),
    ]) {
      if (rank)
        check(Object.hasOwn(pack.ranks ?? {}, rank), path, `未知身份 ${rank}`);
      const fixed = loadout?.fixed ?? [];
      const candidates = loadout?.pool?.entries.map(({ id }) => id) ?? [];
      check(
        candidates.every((ref) => !fixed.includes(ref)),
        path,
        '固定技能包和候选重复',
      );
      kitRefs([...fixed, ...candidates], path);
    }
    traitRefs(entry.traits ?? [], path);
    registry(entry.variants ?? [], `${path} 变体`);
    for (const variant of entry.variants ?? []) {
      for (const rank of variant.ranks ?? [])
        check(Object.hasOwn(pack.ranks ?? {}, rank), path, `未知身份 ${rank}`);
      kitRefs(variant.addKits ?? [], `${path}.${variant.id}`);
      traitRefs(variant.traits ?? [], `${path}.${variant.id}`);
    }
  }
  for (const entry of pack.characters ?? []) {
    const path = `characters.${entry.id}`;
    check(
      Object.hasOwn(entry.presets, entry.defaultPreset),
      path,
      '缺少默认预设',
    );
    for (const [presetId, preset] of Object.entries(entry.presets)) {
      baseStats(preset.stats, `${path}.${presetId}`);
      kitRefs(preset.kits ?? [], `${path}.${presetId}`);
    }
  }
  return { ...pack, skillDefs, statusDefs, kitStatusIds };
}

export function validateEnemyTactics(
  catalog: EnemyCatalog,
  tactics: EnemyTactics,
  path: string,
) {
  for (const [kitId, rules] of Object.entries(tactics)) {
    const kit = catalog.kits.find(({ id }) => id === kitId);
    if (!kit) throw new Error(`${path} 未知技能包 ${kitId}`);
    for (const [actionId, adjustment] of Object.entries(rules)) {
      if (
        !kit.actions?.some((action) => (action.id ?? action.skill) === actionId)
      ) {
        throw new Error(`${path} 未知行动 ${kitId}.${actionId}`);
      }
      for (const id of adjustment.targetStatuses ?? []) {
        if (!catalog.statusDefs.has(id))
          throw new Error(`${path} 未知目标状态 ${id}`);
      }
    }
  }
}
