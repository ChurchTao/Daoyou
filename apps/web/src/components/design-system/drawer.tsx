import { cn } from '@app/lib/cn';
import { Drawer as BaseDrawer } from '@base-ui/react/drawer';
import { createContext, useContext, useRef, type ReactNode } from 'react';
import { Button } from './button';
import styles from './drawer.module.css';
import { backdropStyle, OverlayViewport } from './overlay';
import { PaperSurface } from './paper-surface';
import { VerticalScroll } from './scroll-area';
import { TabStrip, type TabItem } from './tabs';

const widths = {
  sm: 'md:w-[min(25rem,92vw)]',
  md: 'md:w-[min(34rem,92vw)]',
  lg: 'md:w-[min(42rem,92vw)]',
  xl: 'md:w-[min(56rem,92vw)]',
};
const bodyInsets =
  'pr-[max(env(safe-area-inset-right),1rem)] pl-[max(env(safe-area-inset-left),1rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pl-5';
const Busy = createContext(false);

function Root<Payload>({
  busy = false,
  onOpenChange,
  ...props
}: BaseDrawer.Root.Props<Payload> & { busy?: boolean }) {
  return (
    <Busy value={busy}>
      <BaseDrawer.Root
        {...props}
        onOpenChange={(open, event) => {
          if (!open && busy && event.reason !== 'imperative-action') {
            event.cancel();
            return;
          }
          onOpenChange?.(open, event);
        }}
      />
    </Busy>
  );
}

interface SurfaceProps {
  placement?: 'responsive' | 'left';
  title: ReactNode;
  /** 任务型默认显示标题；同级页签或对象身份可直接占用这一行。 */
  header?:
    | { kind: 'navigation'; label: string; options: readonly TabItem[] }
    | {
        kind: 'identity';
        name: ReactNode;
        image?: ReactNode;
        detail: ReactNode;
      };
  children: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof widths;
  closeLabel?: ReactNode;
  initialFocus?: BaseDrawer.Popup.Props['initialFocus'];
  layout?: 'preview' | 'workspace';
  bodyLayout?: 'scroll' | 'contained';
  backdrop?: 'map' | 'transparent';
}

// Base UI uses a fixed half-panel threshold and velocity dismissal. Only the
// title strip owns our quarter-panel gesture; scrolling never starts a swipe.
function useTitleDrag(busy: boolean, left: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    id: number;
    origin: number;
    horizontal: boolean;
    size: number;
    distance: number;
  } | null>(null);
  function reset() {
    drag.current = null;
    panel.current?.removeAttribute('data-dragging');
    panel.current?.style.removeProperty('translate');
  }
  const handlers: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown(event) {
      const node = panel.current;
      if (
        !node ||
        busy ||
        !event.isPrimary ||
        event.button !== 0 ||
        (event.target as Element).closest('button,a,input')
      )
        return;
      const horizontal =
        left || window.matchMedia('(min-width: 48rem)').matches;
      drag.current = {
        id: event.pointerId,
        horizontal,
        origin: horizontal ? event.clientX : event.clientY,
        size: horizontal ? node.offsetWidth : node.offsetHeight,
        distance: 0,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event) {
      const current = drag.current;
      const node = panel.current;
      if (!current || !node || current.id !== event.pointerId) return;
      current.distance = Math.max(
        0,
        ((current.horizontal ? event.clientX : event.clientY) -
          current.origin) *
          (left ? -1 : 1),
      );
      node.setAttribute('data-dragging', '');
      node.style.translate = current.horizontal
        ? `${left ? -current.distance : current.distance}px 0`
        : `0 ${current.distance}px`;
    },
    onPointerUp(event) {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      reset();
      if (!busy && current.distance > current.size / 4) close.current?.click();
    },
    onLostPointerCapture(event) {
      if (drag.current?.id === event.pointerId) reset();
    },
  };
  return { panel, close, handlers };
}

function Panel({
  title,
  header,
  headerContent,
  children,
  description,
  footer,
  size = 'md',
  closeLabel = '收起',
  initialFocus,
  placement = 'responsive',
  layout = 'preview',
  bodyLayout = 'scroll',
  backdrop,
  combat = false,
  combatClass,
}: SurfaceProps & {
  combat?: boolean;
  combatClass?: string;
  headerContent?: ReactNode;
}) {
  const busy = useContext(Busy);
  const heading = useRef<HTMLHeadingElement>(null);
  const left = placement === 'left';
  const { panel, close, handlers } = useTitleDrag(busy, left);
  return (
    <BaseDrawer.Portal>
      <BaseDrawer.Backdrop
        className={cn(
          backdropStyle,
          !combat && styles.backdrop,
          backdrop === 'map' && 'bg-ink/20 dark:bg-ink/20',
          backdrop === 'transparent' && 'bg-transparent dark:bg-transparent',
        )}
      />
      <BaseDrawer.VirtualKeyboardProvider>
        <BaseDrawer.Viewport
          render={<OverlayViewport />}
          className="pointer-events-none fixed inset-0 z-50"
        >
          <BaseDrawer.Popup
            ref={panel}
            render={<PaperSurface />}
            initialFocus={combat ? undefined : (initialFocus ?? heading)}
            aria-busy={busy || undefined}
            data-base-ui-swipe-ignore={combat ? undefined : ''}
            className={cn(
              'pointer-events-auto absolute flex flex-col',
              left
                ? 'inset-y-0 left-0 w-[min(20rem,88vw)] border-r pt-(--app-safe-top)'
                : 'inset-x-0 bottom-0 max-h-[calc(var(--overlay-viewport-height,100dvh)*0.88)] border-t md:inset-y-0 md:right-0 md:left-auto md:h-full md:max-h-full md:border-t-0 md:border-l',
              !left && widths[size],
              left && styles.left,
              combat
                ? 'border-ink/20 translate-x-(--drawer-swipe-movement-x) translate-y-(--drawer-swipe-movement-y) shadow-2xl data-ending-style:translate-y-full data-starting-style:translate-y-full data-swiping:transition-none motion-safe:transition-[translate,opacity] motion-safe:duration-200 md:data-ending-style:translate-x-full md:data-ending-style:translate-y-0 md:data-starting-style:translate-x-full md:data-starting-style:translate-y-0'
                : [
                    styles.panel,
                    'border-ink-border text-ink shadow-paper-panel text-base leading-7',
                    !left &&
                      layout === 'workspace' &&
                      'h-[calc(var(--overlay-viewport-height,100dvh)*0.88)] md:h-full',
                  ],
              combatClass,
            )}
          >
            <header
              className={cn(
                'shrink-0 border-b border-dashed pr-[max(env(safe-area-inset-right),1rem)] pl-[max(env(safe-area-inset-left),1rem)] md:pr-[max(env(safe-area-inset-right),1.25rem)] md:pl-5',
                combat
                  ? 'border-ink/15 pt-3 pb-3 md:pt-[max(var(--app-safe-top),1.25rem)]'
                  : 'border-ink-border pb-1 md:pt-[max(var(--app-safe-top),0.625rem)]',
              )}
            >
              <div
                {...(combat ? {} : handlers)}
                className={cn(
                  'flex items-center justify-between gap-3',
                  !combat && styles.titleRow,
                )}
              >
                {header?.kind === 'identity' && header.image && (
                  <div className="flex shrink-0 items-center">
                    {header.image}
                  </div>
                )}
                <div
                  className={
                    combat || header?.kind === 'navigation'
                      ? 'contents'
                      : 'min-w-0 flex-1'
                  }
                >
                  <BaseDrawer.Title
                    ref={heading}
                    tabIndex={combat ? undefined : -1}
                    className={
                      header?.kind === 'navigation' || (combat && headerContent)
                        ? 'sr-only outline-none'
                        : combat
                          ? 'text-lg font-semibold'
                          : 'font-heading min-w-0 text-[1.375rem] leading-[1.35] font-normal wrap-anywhere outline-none'
                    }
                  >
                    {header?.kind === 'identity' ? (
                      <>
                        <span className="sr-only">{title} · </span>
                        {header.name}
                      </>
                    ) : (
                      title
                    )}
                  </BaseDrawer.Title>
                  {header?.kind === 'identity' && (
                    <div className="text-ink-secondary text-sm leading-6 wrap-anywhere">
                      {header.detail}
                    </div>
                  )}
                </div>
                {header?.kind === 'navigation' && (
                  <TabStrip
                    label={header.label}
                    options={header.options}
                    className="min-w-0 flex-1 [&_button]:min-h-11"
                  />
                )}
                {combat && headerContent}
                <BaseDrawer.Close
                  ref={close}
                  disabled={busy}
                  render={
                    <Button
                      variant="secondary"
                      className={
                        combat ? undefined : 'min-h-11 min-w-11 shrink-0'
                      }
                    />
                  }
                >
                  {closeLabel}
                </BaseDrawer.Close>
              </div>
              {description && (
                <BaseDrawer.Description
                  render={<div />}
                  className={cn(
                    'text-ink-secondary text-sm leading-6',
                    combat ? 'mt-2' : 'mb-2',
                  )}
                >
                  {combat ? (
                    description
                  ) : (
                    <VerticalScroll
                      label="抽屉说明"
                      indicator="fade"
                      className="-mr-2"
                      viewportClassName="max-h-[20dvh]"
                      contentClassName="pr-2"
                    >
                      {description}
                    </VerticalScroll>
                  )}
                </BaseDrawer.Description>
              )}
            </header>
            {combat || bodyLayout === 'contained' ? (
              <BaseDrawer.Content
                className={cn(
                  bodyInsets,
                  'min-h-0 flex-1 overscroll-contain',
                  combat
                    ? 'battle-scroll overflow-y-auto pt-4'
                    : 'flex flex-col overflow-hidden pt-2',
                  !combat && footer
                    ? 'pb-4'
                    : 'pb-[max(env(safe-area-inset-bottom),1rem)]',
                )}
              >
                {children}
              </BaseDrawer.Content>
            ) : (
              <BaseDrawer.Content className="flex min-h-0 flex-auto flex-col">
                <VerticalScroll
                  label="抽屉内容"
                  className="flex min-h-0 flex-auto flex-col"
                  viewportClassName="min-h-0 flex-auto"
                  contentClassName={cn(
                    bodyInsets,
                    'pt-4',
                    footer
                      ? 'pb-4'
                      : 'pb-[max(env(safe-area-inset-bottom),1rem)]',
                  )}
                >
                  {children}
                </VerticalScroll>
              </BaseDrawer.Content>
            )}
            {footer && (
              <footer
                className={cn(
                  'shrink-0 border-t border-dashed',
                  combat
                    ? 'border-ink/15 bg-bgpaper px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'
                    : [
                        styles.footer,
                        'border-ink-border px-4 pt-1.5 pb-[max(env(safe-area-inset-bottom),0.5rem)] md:px-5',
                      ],
                )}
              >
                {footer}
              </footer>
            )}
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.VirtualKeyboardProvider>
    </BaseDrawer.Portal>
  );
}
function Surface(props: SurfaceProps) {
  return <Panel {...props} />;
}
export const Drawer = {
  Root,
  Trigger: BaseDrawer.Trigger,
  Close: BaseDrawer.Close,
  Surface,
};

// Dedicated battle commands keep their existing header and swipe treatment.
function CombatSurface({
  className,
  ...props
}: Pick<
  SurfaceProps,
  'title' | 'children' | 'description' | 'size' | 'footer'
> & { className?: string; headerContent?: ReactNode }) {
  return <Panel {...props} combat combatClass={className} />;
}
export const CombatDrawer = { Root: BaseDrawer.Root, Surface: CombatSurface };
