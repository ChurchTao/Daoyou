import { cn } from '@app/lib/cn';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function InkVerticalScroll({
  children,
  label,
  viewportClassName,
  contentClassName,
  className,
}: {
  children: ReactNode;
  label: string;
  viewportClassName: string;
  contentClassName: string;
  className?: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ above: false, below: false });
  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const update = () => {
      const above = viewport.scrollTop > 2;
      const below =
        viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 2;
      setEdges((previous) =>
        previous.above === above && previous.below === below
          ? previous
          : { above, below },
      );
    };
    update();
    viewport.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    observer.observe(content);
    return () => {
      viewport.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);

  return (
    <div className={cn('relative', className)}>
      <div
        ref={viewportRef}
        onMouseDownCapture={(event) => {
          // iOS standalone focuses the tapped row and scrolls the page to it.
          if (event.button !== 0) return;
          const control =
            event.target instanceof Element
              ? event.target.closest('button')
              : null;
          if (control instanceof HTMLButtonElement && !control.disabled) {
            event.preventDefault();
          }
        }}
        className={cn(
          'focus-visible:outline-teal [&::-webkit-scrollbar-thumb]:bg-ink/20 [scrollbar-width:thin] [scrollbar-color:var(--color-ink-border)_transparent] overflow-y-auto overscroll-y-contain focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent',
          viewportClassName,
        )}
        role="group"
        aria-label={label}
        tabIndex={0}
      >
        <div ref={contentRef} className={contentClassName}>
          {children}
        </div>
      </div>
      {edges.above ? (
        <div
          aria-hidden
          className="from-bgpaper pointer-events-none absolute top-0 right-2 left-0 h-4 bg-linear-to-b to-transparent"
        />
      ) : null}
      {edges.below ? (
        <div
          aria-hidden
          className="from-bgpaper pointer-events-none absolute right-2 bottom-0 left-0 h-4 bg-linear-to-t to-transparent"
        />
      ) : null}
    </div>
  );
}
