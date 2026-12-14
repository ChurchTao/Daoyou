import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
/* eslint-disable react-refresh/only-export-components -- provider and hook form one feature boundary */
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  SectTaskActionData,
  SectTaskViewData,
} from '@daoyou/contracts/sect';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';

export type SectTaskViewAction = SectTaskViewData['actions'][number];

interface CurrentOutcome {
  task: SectTaskViewData;
  outcome: SectTaskActionData['outcome'];
}

interface SectTaskInteractionContextValue {
  busy: boolean;
  error?: string;
  outcome?: CurrentOutcome;
  execute(
    task: SectTaskViewData,
    action: SectTaskViewAction,
    input: Record<string, unknown>,
    successMessage?: string,
    requestId?: string,
  ): Promise<SectTaskActionData | undefined>;
  runRaw<T>(
    url: string,
    init: RequestInit,
    successMessage?: string,
  ): Promise<T | undefined>;
  navigate(path: string, options?: { replace?: boolean }): void;
  clearOutcome(): void;
}

const SectTaskInteractionContext =
  createContext<SectTaskInteractionContextValue | null>(null);

export function SectTaskInteractionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [outcome, setOutcome] = useState<CurrentOutcome>();
  const { mutate } = useResourceMutation();
  const { add: addToast } = Toast.useToastManager();
  const routerNavigate = useNavigate();

  const runRaw = useCallback(
    async <T,>(url: string, init: RequestInit, successMessage?: string) => {
      setBusy(true);
      setError(undefined);
      try {
        const result = await mutate<T>(apiFetch(url, init));
        if (successMessage)
          addToast({ title: successMessage, type: 'success' });
        return result;
      } catch (reason) {
        const message =
          reason instanceof Error ? reason.message : '宗门事务失败';
        setError(message);
        addToast({ title: message, type: 'danger' });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [mutate, addToast],
  );

  const execute = useCallback(
    async (
      task: SectTaskViewData,
      action: SectTaskViewAction,
      input: Record<string, unknown>,
      successMessage?: string,
      requestId?: string,
    ) => {
      setOutcome(undefined);
      const result = await runRaw<SectTaskActionData>(
        `/api/sects/current/tasks/${encodeURIComponent(task.definitionId)}/actions/${encodeURIComponent(action.key)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': requestId ?? crypto.randomUUID(),
          },
          body: JSON.stringify({ input }),
        },
        successMessage,
      );
      if (result)
        setOutcome({
          task: result.primaryTask,
          outcome: result.outcome,
        });
      return result;
    },
    [runRaw],
  );
  const clearOutcome = useCallback(() => {
    setOutcome(undefined);
    setError(undefined);
  }, []);

  const value = useMemo<SectTaskInteractionContextValue>(
    () => ({
      busy,
      error,
      outcome,
      execute,
      runRaw,
      navigate: routerNavigate,
      clearOutcome,
    }),
    [busy, clearOutcome, error, execute, outcome, routerNavigate, runRaw],
  );
  return (
    <SectTaskInteractionContext.Provider value={value}>
      {children}
    </SectTaskInteractionContext.Provider>
  );
}

export function useSectTaskInteraction(): SectTaskInteractionContextValue {
  const value = useContext(SectTaskInteractionContext);
  if (!value)
    throw new Error('宗门任务交互必须位于 SectTaskInteractionProvider 内');
  return value;
}
