import type { Attributes } from '@daoyou/game-domain/character';

export function createEmptyAttributeDraft(): Attributes {
  return {
    vitality: 0,
    strength: 0,
    spirit: 0,
    endurance: 0,
    speed: 0,
    willpower: 0,
  };
}

export function sumAttributeDraft(draft: Attributes): number {
  return Object.values(draft).reduce((sum, value) => sum + value, 0);
}

export function updateAttributeDraftPoints(
  draft: Attributes,
  key: keyof Attributes,
  budget: number,
  update: (points: number) => number,
): Attributes {
  const current = draft[key];
  const next = update(current);
  if (!Number.isFinite(next)) return draft;
  const limit = Math.max(0, budget - sumAttributeDraft(draft) + current);
  const points = Math.min(limit, Math.max(0, Math.trunc(next)));
  return points === current ? draft : { ...draft, [key]: points };
}

export function canSubmitAttributeAllocation(args: {
  draft: Attributes;
  unallocatedPoints: number;
  loading?: boolean;
}): boolean {
  const pending = sumAttributeDraft(args.draft);
  return pending > 0 && pending <= args.unallocatedPoints && !args.loading;
}
