import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const submitting = useRef(false);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit() {
    if (submitting.current) return;
    submitting.current = true;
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
      if (mounted.current) setLoading(false);
    }
  }

  return (
    <div className="min-w-0">
      {error && (
        <p role="alert" className="text-crimson text-xs">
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
    </div>
  );
}
