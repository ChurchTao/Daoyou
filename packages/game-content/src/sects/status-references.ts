export function visitCombatRecords(value: unknown,
  inspect: (data: Record<string, unknown>, path: (string | number)[]) => void,
  path: (string | number)[] = []): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => visitCombatRecords(entry, inspect, [...path, index]));
  } else if (value && typeof value === 'object') {
    const data = value as Record<string, unknown>;
    inspect(data, path);
    for (const [key, child] of Object.entries(data)) visitCombatRecords(child, inspect, [...path, key]);
  }
}

const statusReferenceFields = new Set([
  'statusId', 'linkedStatusId', 'markStatusId', 'recoveryStatusId', 'statusIds', 'requireStatusIds',
  'requireAbsentStatusIds', 'consumeOwnedStatusIds', 'removeLinkedStatuses', 'deprioritizeStatusIds',
  'removedStatusIds', 'resolvedStatusIds', 'targetStatusIds', 'targetAbsentStatusIds', 'sourceInitialStatusIds',
  'primaryTargetStatusIds', 'dotStatusId',
]);

export function statusIdsIn(data: Record<string, unknown>, path: (string | number)[],
  visit: (id: string, location: (string | number)[]) => void): void {
  for (const [field, value] of Object.entries(data)) {
    if (statusReferenceFields.has(field) || (data.operation === 'replaceStatusId' && (field === 'from' || field === 'to'))) {
      if (typeof value === 'string') visit(value, [...path, field]);
      else if (Array.isArray(value)) value.forEach((id, index) => {
        if (typeof id === 'string') visit(id, [...path, field, index]);
      });
    } else if (field === 'breakStatus' && value && typeof value === 'object' && 'id' in value && typeof value.id === 'string') {
      visit(value.id, [...path, field, 'id']);
    }
  }
}

export function statusReferences(value: unknown, found = new Set<string>()): Set<string> {
  visitCombatRecords(value, (data, path) => statusIdsIn(data, path, id => found.add(id)));
  return found;
}

/** When replacing one combat pack, its own status catalog supersedes the shipped one. */
export function validatePackStatuses(value: unknown, namespace: string, ids: ReadonlySet<string>,
  issue: (path: (string | number)[], message: string) => void): void {
  visitCombatRecords(value, (data, path) => statusIdsIn(data, path, (id, location) => {
    if (id.startsWith(namespace + '.') && !ids.has(id)) issue(location, '状态引用不存在：' + id);
  }));
}
