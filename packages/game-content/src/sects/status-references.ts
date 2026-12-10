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
  if (Array.isArray(value)) {
    for (const child of value) statusReferences(child, found);
  } else if (value && typeof value === 'object') {
    statusIdsIn(value as Record<string, unknown>, [], id => found.add(id));
    for (const child of Object.values(value)) statusReferences(child, found);
  }
  return found;
}
