export type GameDockBadge = boolean | number | null | undefined;

export function getCoreDockItemBadge(
  itemId: string,
  input: {
    unreadMailCount: number;
    unreadDirectMessages?: number;
    pendingFriendRequests?: number;
    hasUnallocatedAttributePoints: boolean;
  },
): GameDockBadge {
  if (itemId === 'friends') {
    return (
      input.unreadMailCount +
      (input.unreadDirectMessages ?? 0) +
      (input.pendingFriendRequests ?? 0)
    );
  }
  if (itemId === 'cultivator') {
    return input.hasUnallocatedAttributePoints;
  }
  return undefined;
}
