import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';
import { useDialogSubmission } from './dialog';

interface DialogSubmitProps {
  children: ReactNode;
  action: () => unknown | Promise<unknown>;
  onComplete: () => void;
  loadingLabel?: string;
}

export function DialogSubmit({
  children,
  action,
  onComplete,
  loadingLabel,
}: DialogSubmitProps) {
  const setPending = useDialogSubmission();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const submitting = useRef(false);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (submitting.current) setPending?.(false);
    };
  }, [setPending]);

  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
    setPending?.(true);
    setLoading(true);
    setError(undefined);
    try {
      await action();
      if (mounted.current) onComplete();
    } catch (failure) {
      if (mounted.current)
        setError(failure instanceof Error ? failure.message : '操作未能完成');
    } finally {
      submitting.current = false;
      if (mounted.current) {
        setPending?.(false);
        setLoading(false);
      }
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-crimson order-first basis-full text-sm">
          {error}
        </p>
      )}
      <Button
        variant="primary"
        loading={loading}
        loadingLabel={loadingLabel}
        onClick={() => void submit()}
      >
        {children}
      </Button>
    </>
  );
}
