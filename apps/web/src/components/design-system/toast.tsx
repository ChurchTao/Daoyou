import { Toast } from '@base-ui/react/toast';
import { Button } from './button';
import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';

export { Toast };

const colors: Record<string, string> = {
  success: 'border-teal/50',
  warning: 'border-wood/55',
  danger: 'border-crimson/55',
};

function ToastList() {
  const { toasts } = Toast.useToastManager<{ hideClose?: boolean }>();
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      swipeDirection={toast.data?.hideClose ? [] : ['left', 'right', 'down']}
      className={cn(
        'bg-bgpaper text-ink pointer-events-auto border border-ink/25 p-3 text-[0.9rem] leading-[1.6] shadow',
        'data-behind:hidden data-expanded:block data-limited:hidden',
        'motion-safe:transition-opacity data-starting-style:opacity-0 data-ending-style:opacity-0',
        colors[toast.type ?? ''],
      )}
    >
      <Toast.Content className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <Toast.Title className="wrap-anywhere" />
          <Toast.Description className="text-ink-secondary wrap-anywhere" />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {toast.actionProps && (
            <Toast.Action render={<Button variant="primary" />} />
          )}
          {!toast.data?.hideClose && (
            <Toast.Close render={<Button variant="ghost" />}>撤去</Toast.Close>
          )}
        </div>
      </Toast.Content>
    </Toast.Root>
  ));
}

export function AppToasts({
  children,
  placement,
}: {
  children: ReactNode;
  placement?: 'top';
}) {
  return (
    <Toast.Provider timeout={3600} limit={4}>
      {children}
      <Toast.Portal>
        <Toast.Viewport
          aria-label="通知（F6）"
          className={cn(
            'pointer-events-none fixed right-[max(env(safe-area-inset-right),0.75rem)] left-[max(env(safe-area-inset-left),0.75rem)] z-80 flex flex-col gap-2 md:right-auto md:left-1/2 md:w-md md:-translate-x-1/2',
            placement === 'top'
              ? 'top-[calc(max(var(--app-safe-top,0px),env(safe-area-inset-top))+8rem)] min-[88rem]:top-[max(var(--app-safe-top,0px),0.75rem)] min-[88rem]:right-[max(env(safe-area-inset-right),0.75rem)] min-[88rem]:left-auto min-[88rem]:w-68 min-[88rem]:translate-x-0'
              : 'bottom-[calc(env(safe-area-inset-bottom)+5rem)]',
          )}
        >
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
