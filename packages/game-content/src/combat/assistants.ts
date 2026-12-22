import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import type { CombatV6SectId } from '@daoyou/game-domain/combat';
import { AutoPlanV2Schema } from '@daoyou/game-domain/combat/auto';
import { z } from 'zod';
import { COMBAT_V6_SECT_DEFINITIONS } from '../sects/registry.js';
import raw from './data/assistants.json' with { type: 'json' };

const key = z.string().regex(/^[a-z][a-z0-9_]*$/);
const weight = z.int().min(0).max(100);
// 与六维顺序一致：体、力、灵、耐、速、意志；余点归体。
const profile = z
  .tuple([weight, weight, weight, weight, weight, weight])
  .refine(
    (values) => values.reduce((sum, v) => sum + v, 0) === 100,
    '助战分配权重之和须为 100',
  );
const character = z.strictObject({
  id: z.string().regex(/^assistant\.[a-z][a-z0-9_]*$/),
  personId: key,
  name: z.string().trim().min(1),
  role: z.enum(ASSISTANT_ROLES),
  behavior: z.string().trim().min(1).max(80),
  price: z.int().positive().max(1000000),
  status: z.enum(['active', 'unlisted', 'disabled']),
  sectId: z.custom<CombatV6SectId>(
    (id) =>
      typeof id === 'string' && Object.hasOwn(COMBAT_V6_SECT_DEFINITIONS, id),
  ),
  pathId: z.string().min(1),
  profile: key,
  rules: AutoPlanV2Schema.shape.character.shape.rules.optional(),
});

export function loadAssistantPack(data: unknown) {
  const pack = z
    .strictObject({
      formatVersion: z.literal(1),
      revision: z.string().trim().min(1).max(64),
      weekly: z.strictObject({
        size: z.int().min(7).max(18),
        pinned: z.array(character.shape.id),
        fallback: z.array(character.shape.id),
      }),
      profiles: z.record(key, profile),
      characters: z.array(character).min(1),
    })
    .parse(data);
  const ids = new Set<string>();
  for (const entry of pack.characters) {
    if (ids.has(entry.id)) throw new Error(`助战 ID 重复：${entry.id}`);
    ids.add(entry.id);
    if (!Object.hasOwn(pack.profiles, entry.profile))
      throw new Error(`${entry.id} 缺少属性模板：${entry.profile}`);
    if (
      !COMBAT_V6_SECT_DEFINITIONS[entry.sectId].paths.some(
        (path) => path.id === entry.pathId,
      )
    )
      throw new Error(`${entry.id} 流派不属于本宗：${entry.pathId}`);
  }
  const { size, pinned, fallback } = pack.weekly;
  const roster = fallback.map((id) =>
    pack.characters.find((c) => c.id === id && c.status === 'active'),
  );
  if (
    fallback.length !== size ||
    roster.some((c) => !c) ||
    new Set(roster.map((c) => c?.personId)).size !== size ||
    new Set(pinned).size !== pinned.length ||
    pinned.some((id) => !fallback.includes(id)) ||
    ASSISTANT_ROLES.some((role) => !roster.some((c) => c?.role === role)) ||
    roster.filter((c) => c?.role === 'physical' || c?.role === 'magical')
      .length < 3
  )
    throw new Error('周免保底阵容无效');
  return pack;
}

/** 首发目录。修改人物、价格或轮换策略时同步更新 revision。 */
export const ASSISTANT_PACK = loadAssistantPack(raw);
