import { useAssistantDirectory } from '@app/components/feature/assistants/useAssistantDirectory';
import type { AssistantSelection } from '@daoyou/game-domain/assistants';
import { useState } from 'react';

import { resolveAssistantSlots } from '@daoyou/game-rules/assistants/recommend';
export function useTravelParty(preview?: AssistantSelection, enabled = true) {
  const data = useAssistantDirectory(enabled);
  const [editing, setEditing] = useState(false);
  const [solo, setSolo] = useState(preview === 'solo');
  const dir = data.directory;
  const original = dir?.book.presets[dir.book.active].slots;
  const slots =
    dir && original
      ? resolveAssistantSlots(original, dir.characters)
      : undefined;
  const members =
    slots?.flatMap((id) => dir?.characters.filter((c) => c.id === id) ?? []) ??
    [];
  const replacements =
    slots?.flatMap((id, i) => {
      const prev = original?.[i];
      if (!prev || prev === id) return [];
      const name = (key: string) =>
        dir?.characters.find((c) => c.id === key)?.name ?? '已失效道友';
      return [`${name(prev)}本场${id ? `由${name(id)}替补` : '暂时空席'}`];
    }) ?? [];
  const selection: AssistantSelection | undefined = solo
    ? 'solo'
    : slots && !data.error
      ? { slots }
      : undefined;
  const confirmed =
    !enabled ||
    (selection === 'solo' || preview === 'solo'
      ? selection === preview
      : !!selection &&
        !!preview &&
        selection.slots.every((id, i) => id === preview.slots[i]));
  return {
    ...data,
    editing,
    setEditing,
    solo,
    setSolo,
    selection,
    members,
    replacements,
    confirmed,
    ready: confirmed && !editing,
  };
}
