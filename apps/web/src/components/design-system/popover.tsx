import { cn } from '@app/lib/cn';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Button } from './button';
import { PaperSurface } from './paper-surface';
import styles from './popover.module.css';

// Slots and inline explanations share one active anchor. A late dismiss from
// the previous trigger must never close the next one.
const changes = new EventTarget();
let activeId: string | null = null;
function subscribe(listener: () => void) {
  changes.addEventListener('change', listener);
  return () => changes.removeEventListener('change', listener);
}
function activate(id: string | null) {
  if (activeId === id) return;
  activeId = id;
  changes.dispatchEvent(new Event('change'));
}
function dismiss(id: string) {
  if (activeId === id) activate(null);
}
export function usePopover(enabled = true) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const open = useSyncExternalStore(
    subscribe,
    () => activeId === id,
    () => false,
  );
  useEffect(() => {
    if (!open) return;
    const target = ref.current;
    if (!enabled || !target) {
      dismiss(id);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) dismiss(id);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [id, open, enabled]);
  useEffect(() => () => dismiss(id), [id]);
  function setOpen(next: boolean) {
    if (next && enabled) activate(id);
    else dismiss(id);
  }
  return {
    root: {
      modal: false,
      open: open && enabled,
      triggerId: id,
      onOpenChange: setOpen,
    },
    trigger: { id, ref, openOnHover: enabled, delay: 350, closeDelay: 220 },
    setOpen,
  };
}

const desktop = '(min-width: 48rem)';
function subscribeWidth(listener: () => void) {
  const query = window.matchMedia(desktop);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
interface SurfaceProps {
  label: string;
  variant?: 'info' | 'item';
  children: ReactNode | (() => ReactNode);
  finalFocus?: BasePopover.Popup.Props['finalFocus'];
}
// Only mounted by Portal. Do not build the preview models for a whole bag
// just to keep the active popup mounted through its exit transition.
function Panel({
  label,
  variant = 'info',
  children,
  finalFocus,
}: SurfaceProps) {
  const wide = useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia(desktop).matches,
    () => false,
  );
  const item = variant === 'item';
  const beside = item && wide;
  return (
    <BasePopover.Positioner
      side={beside ? 'right' : 'top'}
      align={beside ? 'start' : 'center'}
      sideOffset={8}
      collisionPadding={12}
      collisionAvoidance={{
        side: 'flip',
        align: 'shift',
        fallbackAxisSide: beside ? 'start' : 'none',
      }}
      className="z-[75] data-anchor-hidden:invisible"
    >
      <BasePopover.Popup
        render={<PaperSurface />}
        aria-label={label}
        initialFocus={false}
        finalFocus={finalFocus}
        className={cn(
          styles.panel,
          'text-ink border-ink-border max-h-(--available-height) max-w-(--available-width) overflow-y-auto overscroll-contain border text-left text-sm leading-6 wrap-anywhere',
          item ? 'w-80 p-3' : 'w-72 px-3 py-2.5',
        )}
      >
        {typeof children === 'function' ? children() : children}
      </BasePopover.Popup>
    </BasePopover.Positioner>
  );
}
function Surface(props: SurfaceProps) {
  return (
    <BasePopover.Portal>
      <Panel {...props} />
    </BasePopover.Portal>
  );
}
function Actions({ children }: { children: ReactNode }) {
  return (
    <footer className="border-ink-border space-y-2 border-t border-dashed pt-2">
      {children}
    </footer>
  );
}
export const Popover = {
  Root: BasePopover.Root,
  Trigger: BasePopover.Trigger,
  Surface,
  Actions,
};

export function InfoPopover({
  label,
  title,
  children,
  trigger,
}: {
  label: string;
  title?: ReactNode;
  children: ReactNode;
  trigger?: BasePopover.Trigger.Props['render'];
}) {
  const popover = usePopover();
  return (
    <Popover.Root {...popover.root}>
      <Popover.Trigger
        {...popover.trigger}
        className={styles.trigger}
        render={
          trigger ?? (
            <Button variant="icon" className="size-11 cursor-help">
              ⓘ
            </Button>
          )
        }
        aria-label={label}
      />
      <Popover.Surface label={label}>
        {title && (
          <h3 className="mb-1 text-base leading-6 font-semibold">{title}</h3>
        )}
        {children}
      </Popover.Surface>
    </Popover.Root>
  );
}

/** A supplementary visual label for a control that already has an accessible name. */
export function TooltipGroup({ children }: { children: ReactNode }) {
  return <BaseTooltip.Provider timeout={400}>{children}</BaseTooltip.Provider>;
}

export function Tooltip({
  label,
  render,
}: {
  label: string;
  render: BaseTooltip.Trigger.Props['render'];
}) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger
        render={render}
        delay={500}
        closeDelay={120}
        className="data-popup-open:text-crimson data-popup-open:bg-ink/10"
      />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          side="top"
          sideOffset={8}
          collisionPadding={12}
          collisionAvoidance={{
            side: 'flip',
            align: 'shift',
            fallbackAxisSide: 'none',
          }}
          className="z-[70] data-anchor-hidden:invisible"
        >
          <BaseTooltip.Popup
            render={<PaperSurface />}
            className={cn(
              styles.tooltip,
              'text-ink border-ink-border border px-2 py-1 text-sm leading-5 wrap-anywhere',
            )}
          >
            {label}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
