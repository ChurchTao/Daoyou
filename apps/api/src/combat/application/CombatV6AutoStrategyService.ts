import type { AutoMutation, AutoSettings } from '@daoyou/contracts/combat/auto';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import type { AutoPlanV2 } from '@daoyou/game-domain/combat/auto';
import { activeBeastSkills } from '@daoyou/game-rules/beasts/projection';
import {
  autoCatalogV2,
  validateAutoPolicyV2,
  type AutoCatalogV2,
} from '@daoyou/game-rules/combat/auto';
import { projectCharacterToCombatV6 } from '@daoyou/game-rules/combat/projection';
import { db, type DbExecutor } from '@server/lib/drizzle/db.js';
import { sectCombatStates } from '@server/lib/drizzle/schema.js';
import {
  readAutoStrategyBook,
  writeAutoStrategyBook,
} from '@server/lib/repositories/combatV6AutoStrategyRepository.js';
import { lockCultivatorForStateMutation } from '@server/lib/repositories/playerStateRepository.js';
import { eq } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { assembleCombatV6TrainingPlayer } from './CombatV6BuildService.js';

export class AutoStrategyError extends Error {}
type View = AutoSettings<AutoCatalogV2>;
export async function autoStrategySettings(
  owner: string,
  q: DbExecutor,
): Promise<View> {
  const { player, membershipId } = await assembleCombatV6TrainingPlayer(
    owner,
    q,
  );
  const sect = player.sect;
  if (!sect?.activePathId) throw new AutoStrategyError('请先选择宗门流派');
  const path = COMBAT_V6_SECT_DEFINITIONS[sect.sectId].paths.find(
    (p) => p.id === sect.activePathId,
  );
  if (!path) throw new AutoStrategyError('当前流派无效');
  if (q !== db) {
    const [current] = await q
      .select({ path: sectCombatStates.activePathId })
      .from(sectCombatStates)
      .where(eq(sectCombatStates.membershipId, membershipId))
      .for('update');
    if (current?.path !== path.id)
      throw new AutoStrategyError('流派已变化，请重新读取');
  }
  const projected = projectCharacterToCombatV6({
    ...player,
    side: 0,
    slot: 0,
    resourcePolicy: 'full',
  });
  if (!projected.ok) throw new AutoStrategyError('当前构筑无法编译');
  const { unit } = projected;
  const resources = (unit.resources ?? []).map(({ id, name }) => ({
    id,
    name,
  }));
  const ids = resources.map((r) => r.id);
  const statuses = [...projected.statusDefs, ...BEAST_STATUS_DEFS];
  const skills = (unit.skills ?? []).flatMap(
    (id) =>
      unit.skillOverrides?.find((s) => s.id === id) ??
      projected.skills.find((s) => s.id === id) ??
      [],
  );
  const order = player.beasts?.lineup.carriedBeastIds ?? [];
  const common = autoCatalogV2('common', [], ids, statuses);
  return {
    sectId: sect.sectId,
    sectName: COMBAT_V6_SECT_DEFINITIONS[sect.sectId].name,
    pathId: path.id,
    pathName: path.name,
    book: await readAutoStrategyBook(owner, path.id, q),
    resources,
    character: autoCatalogV2('character', skills, ids, statuses),
    common,
    beasts: [...(player.beasts?.beasts ?? [])]
      .sort((a, b) => {
        const rank = (id: string) =>
          order.includes(id) ? order.indexOf(id) : order.length;
        return rank(a.id) - rank(b.id);
      })
      .map((b) => {
        const active = activeBeastSkills(b);
        return {
          id: b.id,
          name: b.name,
          level: b.level,
          speciesId: b.speciesId,
          isMutant: b.isMutant,
          carried: !!player.beasts?.lineup.carriedBeastIds.includes(b.id),
          lead: player.beasts?.lineup.leadBeastId === b.id,
          catalog: autoCatalogV2(
            'beast',
            BEAST_SKILLS.filter((s) => active.includes(s.id)),
            ids,
            statuses,
          ),
        };
      }),
  };
}
export function readCombatAutoStrategy(owner: string) {
  return autoStrategySettings(owner, db);
}
function validateAndFilterPlan(
  view: View,
  plan: AutoPlanV2,
  previous: AutoPlanV2 | null,
): AutoPlanV2 {
  type Policy = AutoPlanV2['character'] | AutoPlanV2['beasts']['common'];
  function check(
    label: string,
    policy: Policy,
    catalog: AutoCatalogV2,
    old?: Policy,
  ) {
    const issues = validateAutoPolicyV2(policy, catalog);
    for (const issue of issues) {
      const index = /^rules\[(\d+)\]/.exec(issue.path)?.[1];
      const rule =
        index === undefined ? undefined : policy.rules[Number(index)];
      // Preserve an unchanged disabled row after an ability was lost. Never accept a new invalid reference.
      if (
        rule &&
        !rule.enabled &&
        old?.rules.some((r) =>
          isDeepStrictEqual({ ...r, enabled: false }, rule),
        )
      )
        continue;
      throw new AutoStrategyError(
        `${label} · ${issue.path} · ${issue.message}`,
      );
    }
  }
  check('人物', plan.character, view.character, previous?.character);
  check('灵兽通用', plan.beasts.common, view.common, previous?.beasts.common);
  const byInstance: AutoPlanV2['beasts']['byInstance'] = {};
  for (const beast of view.beasts) {
    const policy = plan.beasts.byInstance[beast.id];
    if (!policy) continue;
    check(
      beast.name,
      policy,
      beast.catalog,
      previous?.beasts.byInstance[beast.id],
    );
    byInstance[beast.id] = policy;
  }
  return { ...plan, beasts: { ...plan.beasts, byInstance } };
}
export function checkStrategyRevision(
  view: View,
  input: { pathId: string; expectedRevision: number },
) {
  if (view.pathId !== input.pathId)
    throw new AutoStrategyError(`当前流派已变为${view.pathName}，请重新读取`);
  const { book } = view;
  if (book.revision !== input.expectedRevision)
    throw new AutoStrategyError('战术已在其他页面修改，请重新读取后比较');
  return book;
}
export function updateCombatAutoStrategy(owner: string, input: AutoMutation) {
  return db.transaction(async (tx) => {
    await lockCultivatorForStateMutation(tx, owner);
    const view = await autoStrategySettings(owner, tx);
    const book = checkStrategyRevision(view, input);
    if (input.op === 'useDefault') book.activeSlot = null;
    else if (input.op === 'removeSlot') {
      if (!book.slots[input.slot])
        throw new AutoStrategyError('这个位置还没有方案');
      book.slots[input.slot] = null;
      if (book.activeSlot === input.slot) book.activeSlot = null;
    } else {
      const previous = book.slots[input.slot];
      const plan = input.op === 'activate' ? previous : input.plan;
      if (!plan) throw new AutoStrategyError('请先保存这套战术');
      book.slots[input.slot] = validateAndFilterPlan(view, plan, previous);
      book.activeSlot = input.slot;
    }
    book.revision++;
    await writeAutoStrategyBook(owner, view.pathId, book, tx);
    return view;
  });
}
