import { apiFetch } from '@app/lib/api/fetch';
import type { AssistantDirectory } from '@daoyou/contracts/assistants';
import { useCallback, useEffect, useRef, useState } from 'react';
export function useAssistantDirectory(enabled = true) {
  const [directory, setDirectory] = useState<AssistantDirectory>();
  const [error, setError] = useState('');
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
    window.addEventListener('focus', reload);
    return () => {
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
    error,
    reload,
    update: (next: AssistantDirectory) => {
      seq.current++;
      setDirectory(next);
    },
  };
}
