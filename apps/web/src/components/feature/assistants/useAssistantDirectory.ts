import { combatV6Request } from '@app/components/feature/combat-v6/request';
import { apiFetch } from '@app/lib/api/fetch';
import type { AssistantDirectory } from '@daoyou/contracts/assistants';
import type { BeastManagementView } from '@daoyou/contracts/beasts';
import { useCallback, useEffect, useRef, useState } from 'react';
export function useAssistantDirectory(enabled = true) {
  const [directory, setDirectory] = useState<AssistantDirectory>();
  const [error, setError] = useState('');
  const [beast, setBeast] = useState('读取中…');
  const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!enabled) return;
    const token = ++seq.current;
    try {
      const r = await apiFetch('/api/assistants');
      if (!r.ok) throw new Error();
      const data: AssistantDirectory = await r.json();
      if (token === seq.current) {
        setDirectory(data);
        setError('');
      }
    } catch {
      if (token === seq.current) setError('道友录读取失败，请刷新后再试。');
    }
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    void Promise.resolve().then(reload);
    const controller = new AbortController();
    void combatV6Request<BeastManagementView>('/api/combat-v6/beasts', {
      signal: controller.signal,
    })
      .then((view) =>
        setBeast(
          view.beasts.find((b) => b.id === view.lineup.leadBeastId)?.name ??
            '未安排',
        ),
      )
      .catch(() => {
        if (!controller.signal.aborted) setBeast('暂不可查');
      });
    window.addEventListener('focus', reload);
    return () => {
      controller.abort();
      window.removeEventListener('focus', reload);
    };
  }, [reload, enabled]);
  const expires = directory?.expiresAt;
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(
      () => void reload(),
      Math.max(1000, Date.parse(expires) - Date.now() + 250),
    );
    return () => clearTimeout(timer);
  }, [expires, reload]);
  return {
    directory,
    beast,
    error,
    reload,
    update: (next: AssistantDirectory) => {
      seq.current++;
      setDirectory(next);
    },
  };
}
