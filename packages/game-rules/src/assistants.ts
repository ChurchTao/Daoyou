import { SeededRng } from '@daoyou/combat-core/rng';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import {
  ASSISTANT_ROLES,
  type AssistantBook,
  type AssistantPreset,
} from '@daoyou/game-domain/assistants';

import {
  assistantAbilities,
  coversAssistantNeeds,
} from './combat/assistant-coverage.js';
import { projectAssistant } from './combat/assistants.js';

export function assistantWeek(now: Date) {
  // 北京时间固定 UTC+8，周一零点切换。
  const day = new Date(now.getTime() + 8 * 3600000);
  day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return {
    week: day.toISOString().slice(0, 10),
    expiresAt: new Date(
      day.getTime() + 7 * 86400000 - 8 * 3600000,
    ).toISOString(),
  };
}

type Character = (typeof ASSISTANT_PACK.characters)[number];
const damage = (c: Character) => c.role === 'physical' || c.role === 'magical';
const abilities = new Map(
  ASSISTANT_PACK.characters
    .filter((c) => c.status === 'active')
    .map((c) => [c.id, assistantAbilities(projectAssistant, c.id)]),
);
if (
  !coversAssistantNeeds(
    abilities,
    ASSISTANT_PACK.weekly.fallback.map((id) => ({ id })),
  )
)
  throw new Error('周免保底阵容缺少低境点杀、群攻、治疗或复活');

export function weeklyAssistants(week: string, previous: readonly string[]) {
  const { characters, weekly, revision } = ASSISTANT_PACK;
  const seed = Array.from(`${week}/${revision}`).reduce(
    (s, c) => Math.imul(s, 31) + c.charCodeAt(0),
    0,
  );
  const recent = new Set(
    characters.filter((c) => previous.includes(c.id)).map((c) => c.personId),
  );
  const candidates = new SeededRng(seed)
    .shuffle(characters.filter((c) => c.status === 'active'))
    .sort(
      (a, b) => Number(recent.has(a.personId)) - Number(recent.has(b.personId)),
    );
  const chosen = weekly.pinned.map((id) =>
    candidates.find((c) => c.id === id)!,
  );
  function fill(): boolean {
    const missing = ASSISTANT_ROLES.find(
      (role) => !chosen.some((c) => c.role === role),
    );
    const needDamage = chosen.filter(damage).length < 3;
    if (chosen.length === weekly.size)
      return !missing && !needDamage && coversAssistantNeeds(abilities, chosen);
    for (const c of candidates) {
      if (
        (missing ? c.role !== missing : needDamage && !damage(c)) ||
        chosen.some((x) => x.personId === c.personId)
      )
        continue;
      chosen.push(c);
      if (fill()) return true;
      chosen.pop();
    }
    return false;
  }
  if (!fill()) throw new Error('周免名单无法满足职责与神通要求');
  return chosen.map((c) => c.id);
}

export function assistantAccess(
  c: Character,
  free: readonly string[],
  ownedIds: readonly string[],
) {
  const owned = ownedIds.includes(c.id);
  const weekly = c.status === 'active' && free.includes(c.id);
  return {
    owned,
    weekly,
    available: c.status !== 'disabled' && (owned || weekly),
    price: c.status === 'active' && !owned ? c.price : null,
  };
}

export function validateAssistantSlots(
  slots: AssistantPreset['slots'],
  free: readonly string[],
  owned: readonly string[],
  previous?: AssistantPreset['slots'],
) {
  const people = new Set<string>();
  for (const [index, id] of slots.entries()) {
    if (id === null) continue;
    const c = ASSISTANT_PACK.characters.find((entry) => entry.id === id);
    if (
      previous?.[index] !== id &&
      (!c || !assistantAccess(c, free, owned).available)
    )
      return '道友已到期或不可用，请重新选择';
    if (!c) continue;
    if (people.has(c.personId)) return '同一位道友不能重复上阵';
    people.add(c.personId);
  }
}

export function reviseAssistantBook(
  book: AssistantBook,
  change: { expectedRevision: number } & (
    { index: number; preset: AssistantPreset } | { active: number | null }
  ),
  free: readonly string[],
  owned: readonly string[],
) {
  if (change.expectedRevision !== book.revision)
    return { error: '阵容已变更，请刷新后重试' } as const;
  const next = structuredClone(book);
  if ('active' in change) {
    next.active = change.active;
  } else {
    // 换周后允许逐席调整。原位失效者仍由开战时临时替补，不能新选或搬移。
    const error = validateAssistantSlots(
      change.preset.slots,
      free,
      owned,
      book.presets[change.index].slots,
    );
    if (error) return { error } as const;
    next.presets[change.index] = structuredClone(change.preset);
  }
  next.revision++;
  return { book: next } as const;
}
