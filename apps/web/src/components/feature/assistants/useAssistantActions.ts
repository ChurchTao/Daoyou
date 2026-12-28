import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AssistantDirectory,
  AssistantSave,
} from '@daoyou/contracts/assistants';
import type {
  AssistantBook,
  AssistantPreset,
} from '@daoyou/game-domain/assistants';
import { useRef, useState } from 'react';

type Change =
  { active: number | null } | { index: number; preset: AssistantPreset };
export type AssistantActionProps = {
  directory: AssistantDirectory;
  reload: () => Promise<void>;
  update: (d: AssistantDirectory) => void;
  stale: boolean;
};
export function useAssistantActions({
  directory,
  reload,
  update,
  stale,
}: AssistantActionProps) {
  const { book } = directory;
  const { mutate } = useResourceMutation();
  const { add } = Toast.useToastManager();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  async function submit(
    payload: Change & Pick<AssistantSave, 'expectedRevision'>,
  ) {
    if (lock.current) throw new Error('操作正在进行');
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key)
      attempt.current = { key, requestId: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    try {
      const result = await mutate<AssistantBook>(
        apiFetch('/api/assistants/preset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            requestId: attempt.current.requestId,
          }),
        }),
      );
      attempt.current = null;
      return result;
    } catch (e) {
      await reload();
      throw e;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function save(change: Change) {
    if (busy || stale) return false;
    try {
      const next = await submit({
        expectedRevision: book.revision,
        ...change,
      });
      update({ ...directory, book: next });
      if ('active' in change)
        add({
          type: 'success',
          title:
            change.active === null
              ? '已停用助阵'
              : `已启用${next.presets[change.active].name}`,
        });
      void reload();
      return true;
    } catch (e) {
      add({
        type: 'danger',
        title: e instanceof Error ? e.message : '阵容未保存',
      });
      return false;
    }
  }
  return { busy, save };
}
