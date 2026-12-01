import { cn } from '@app/lib/cn';
import { useBodyScrollLock } from '@app/lib/hooks/useBodyScrollLock';
import { useOverlayViewport } from '@app/lib/hooks/useOverlayViewport';
import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { InkButton } from './InkButton';

export type InkDetailDrawerSize = 'sm' | 'md' | 'lg' | 'xl';

export interface InkDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  headerContent?: ReactNode;
  children: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: InkDetailDrawerSize;
  closeLabel?: string;
  closeOnEscape?: boolean;
  closeOnOverlayClick?: boolean;
  className?: string;
  bodyClassName?: string;
  overlayClassName?: string;
}

const drawerSizeClass: Record<InkDetailDrawerSize, string> = {
  sm: 'md:w-[min(25rem,92vw)]',
  md: 'md:w-[min(34rem,92vw)]',
  lg: 'md:w-[min(42rem,92vw)]',
  xl: 'md:w-[min(56rem,94vw)]',
};

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** 适用于详情与辅助操作的响应式抽屉：移动端底部展开，桌面端右侧展开。 */
export function InkDetailDrawer({
  isOpen,
  onClose,
  title,
  headerContent,
  children,
  description,
  footer,
  size = 'lg',
  closeLabel = '收起',
  closeOnEscape = true,
  closeOnOverlayClick = true,
  className,
  bodyClassName,
  overlayClassName = 'ink-overlay',
}: InkDetailDrawerProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useBodyScrollLock(isOpen);
  useOverlayViewport(viewportRef, isOpen);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusTimer = window.setTimeout(() => panelRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !closeOnEscape) return;
      const overlays = document.querySelectorAll(
        '[data-ink-detail-overlay], [data-ink-modal-overlay]',
      );
      if (overlays.item(overlays.length - 1) !== viewportRef.current) return;
      if (viewportRef.current?.querySelector('[popover]:popover-open')) return;
      event.stopImmediatePropagation();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [closeOnEscape, isOpen]);

  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(focusableSelector),
    ).filter(
      (element) =>
        !element.hasAttribute('disabled') &&
        element.checkVisibility({ visibilityProperty: true }),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panel)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={viewportRef}
      className="fixed inset-0 z-50"
      data-ink-detail-overlay
    >
      <button
        type="button"
        tabIndex={-1}
        className={cn(
          'absolute inset-0 h-full w-full cursor-default',
          overlayClassName,
        )}
        aria-label="关闭详情"
        onClick={closeOnOverlayClick ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={trapFocus}
        className={cn(
          'ink-detail-drawer bg-bgpaper border-ink/20 absolute inset-x-0 bottom-0 flex max-h-[calc(var(--overlay-viewport-height,100dvh)*0.88)] flex-col border-t shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:h-full md:max-h-full md:border-t-0 md:border-l',
          drawerSizeClass[size],
          className,
        )}
      >
        <header className="border-ink/15 shrink-0 border-b border-dashed pt-3 pr-[max(env(safe-area-inset-right),1rem)] pb-3 pl-[max(env(safe-area-inset-left),1rem)] md:pt-[max(var(--app-safe-top),1.25rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pl-5">
          <div className="flex items-center justify-between gap-3">
            <h2
              id={titleId}
              className={headerContent ? 'sr-only' : 'text-lg font-semibold'}
            >
              {title}
            </h2>
            {headerContent}
            <InkButton onClick={onClose} variant="secondary">
              {closeLabel}
            </InkButton>
          </div>
          {description ? (
            <div
              id={descriptionId}
              className="text-ink-secondary mt-2 text-sm leading-6"
            >
              {description}
            </div>
          ) : null}
        </header>
        <div
          className={cn(
            'battle-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4 pr-[max(env(safe-area-inset-right),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] pl-[max(env(safe-area-inset-left),1rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pb-[max(env(safe-area-inset-bottom),1.25rem)] md:pl-5',
            bodyClassName,
          )}
        >
          {children}
        </div>
        {footer ? (
          <footer className="border-ink/15 bg-bgpaper shrink-0 border-t border-dashed pt-3 pr-[max(env(safe-area-inset-right),1rem)] pb-[max(env(safe-area-inset-bottom),0.75rem)] pl-[max(env(safe-area-inset-left),1rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pb-[max(env(safe-area-inset-bottom),1.25rem)] md:pl-5">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
