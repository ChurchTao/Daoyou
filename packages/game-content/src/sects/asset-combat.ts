import { prepareBattleDefinition } from '@daoyou/combat-core/definitions';
import type { SkillDef, StatusDef } from '@daoyou/combat-core/types';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import type { z } from 'zod';
import { validateSectExpressions } from './authoring-expressions.js';
import { normalizeCombatAuthoring } from './combat-authoring.js';
import { configuredEffect } from './combat-effect-shapes.js';
import { combatSkillShape } from './combat-skill-shape.js';
import { combatStatusShape } from './combat-status-shape.js';
import { validatePackStatuses } from './status-references.js';

export function normalizeAssetCombat(data: unknown, filename: string): unknown {
  try {
    return normalizeCombatAuthoring(data, { effectShape: configuredEffect });
  } catch (error) {
    throw new Error(`${filename} · ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function validate<T>(shape: z.ZodType<T>, data: unknown, path: string): T {
  const result = shape.safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors(path, data, result.error.issues));
  return data as T;
}

export const assetSkillBody = combatSkillShape.omit({ id: true, name: true });

export function compileAssetSkill(
  shape: z.ZodType<Omit<SkillDef, 'id' | 'name'>>,
  data: unknown,
  identity: Pick<SkillDef, 'id' | 'name' | 'resourceCosts'>,
  path: string,
): SkillDef {
  return prepareBattleDefinition({ ...identity, ...validate(shape, data, path) });
}

export function compileAssetStatuses(input: readonly unknown[], path: string): StatusDef[] {
  const statuses = input.map((status, index) => validate(combatStatusShape, status, `${path}.${index}`));
  const seen = new Set<string>();
  for (const status of statuses) {
    if (seen.has(status.id)) throw new Error(`${path} · 状态 ID 重复：${status.id}`);
    seen.add(status.id);
  }
  return statuses.map(prepareBattleDefinition);
}

export function validateAssetCombat(skills: readonly SkillDef[], statuses: readonly StatusDef[],
  filename: string, namespace: string): void {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const pack = { skills, statuses };
  const issue = (path: (string | number)[], message: string) => issues.push({ path, message });
  validatePackStatuses(pack, namespace, new Set(statuses.map(status => status.id)), issue);
  validateSectExpressions(pack, issue);
  if (issues.length) throw new Error(formatContentPackErrors(filename, pack, issues));
}
