import type {
  ASSISTANT_ROLES,
  AssistantPreset,
} from '@daoyou/game-domain/assistants';

type Candidate = {
  id: string;
  personId: string;
  role: (typeof ASSISTANT_ROLES)[number];
  available: boolean;
  owned: boolean;
};

/** 只读可用名单。优先补位，同职责先用已结识者，再按目录顺序。 */
export function recommendAssistants<T extends Candidate>(
  catalog: readonly T[],
  sect?: string | null,
) {
  const available = catalog
    .filter((c) => c.available)
    .sort((a, b) => Number(b.owned) - Number(a.owned));
  const order: Candidate['role'][] =
    sect === 'daleiyin'
      ? ['physical', 'magical', 'control']
      : sect === 'bailu'
        ? ['physical', 'magical', 'healer']
        : ['healer', 'physical', 'magical'];
  const team: T[] = [];
  for (const role of [...order, null, null, null]) {
    const next = available.find(
      (c) =>
        (!role || c.role === role) &&
        !team.some((member) => member.personId === c.personId),
    );
    if (next) team.push(next);
    if (team.length === 3) break;
  }
  return team;
}

/** 只为本场补失效席位。先保留全部合法席位和主动留空，再找同职责替补。 */
export function resolveAssistantSlots(
  slots: AssistantPreset['slots'],
  catalog: readonly Candidate[],
): AssistantPreset['slots'] {
  const result: AssistantPreset['slots'] = [...slots];
  const used = new Set(
    catalog
      .filter((c) => c.available && slots.includes(c.id))
      .map((c) => c.personId),
  );
  const available = catalog
    .filter((c) => c.available)
    .sort((a, b) => Number(b.owned) - Number(a.owned));
  for (const [i, id] of slots.entries()) {
    if (id === null) continue;
    const original = catalog.find((c) => c.id === id);
    if (original?.available) continue;
    const next = available.find(
      (c) => c.role === original?.role && !used.has(c.personId),
    );
    result[i] = next?.id ?? null;
    if (next) used.add(next.personId);
  }
  return result;
}
