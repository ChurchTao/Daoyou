import { cn } from '@app/lib/cn';
import { AlertDialog as BaseAlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { Button } from './button';
import styles from './dialog.module.css';
import { backdropStyle, OverlayViewport } from './overlay';
import { PaperSurface } from './paper-surface';
import { VerticalScroll } from './scroll-area';

const Submission = createContext<((pending: boolean) => void) | null>(null);
const Busy = createContext(false);

export function useDialogSubmission() {
  return useContext(Submission);
}

function useDialogGuard(
  busy: boolean,
  onChange: BaseDialog.Root.Props['onOpenChange'],
) {
  const [pending, setPending] = useState(false);
  const locked = busy || pending;
  const onOpenChange: BaseDialog.Root.Props['onOpenChange'] = (open, event) => {
    // A completed action can still close its own handle.
    if (!open && locked && event.reason !== 'imperative-action') {
      event.cancel();
      return;
    }
    onChange?.(open, event);
  };
  return { locked, setPending, onOpenChange };
}

function Root<Payload>({
  busy = false,
  onOpenChange,
  ...props
}: BaseDialog.Root.Props<Payload> & { busy?: boolean }) {
  const guard = useDialogGuard(busy, onOpenChange);
  return (
    <Submission value={guard.setPending}>
      <Busy value={guard.locked}>
        <BaseDialog.Root {...props} onOpenChange={guard.onOpenChange} />
      </Busy>
    </Submission>
  );
}

function AlertRoot<Payload>({
  busy = false,
  onOpenChange,
  ...props
}: BaseAlertDialog.Root.Props<Payload> & { busy?: boolean }) {
  const guard = useDialogGuard(busy, onOpenChange);
  return (
    <Submission value={guard.setPending}>
      <Busy value={guard.locked}>
        <BaseAlertDialog.Root {...props} onOpenChange={guard.onOpenChange} />
      </Busy>
    </Submission>
  );
}

function Close({
  disabled,
  ...props
}: ComponentPropsWithRef<typeof BaseDialog.Close>) {
  const busy = useContext(Busy);
  return <BaseDialog.Close {...props} disabled={busy || disabled} />;
}

const widths = { default: 'max-w-md', wide: 'max-w-2xl', full: 'max-w-5xl' };
interface SurfaceProps {
  title: ReactNode;
  headerAction?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  size?: keyof typeof widths;
  initialFocus?: BaseDialog.Popup.Props['initialFocus'];
  finalFocus?: BaseDialog.Popup.Props['finalFocus'];
}

// Base UI shares the popup parts. Root owns modality, role and outside dismissal.
function DialogPanel({
  title,
  headerAction,
  description,
  footer,
  children,
  size = 'default',
  initialFocus,
  finalFocus,
  alert = false,
}: SurfaceProps & { alert?: boolean }) {
  const locked = useContext(Busy);
  const heading = useRef<HTMLHeadingElement>(null);
  const actions = useRef<HTMLElement>(null);
  const bodyId = useId();
  const focus = () =>
    alert
      ? (actions.current?.querySelector<HTMLElement>('button') ??
        heading.current)
      : heading.current;
  const headingElement = title && (
    <BaseDialog.Title
      ref={heading}
      tabIndex={-1}
      className="font-heading shrink-0 text-left text-[1.375rem] leading-[1.35] font-normal outline-none"
    >
      {title}
    </BaseDialog.Title>
  );
  const controls =
    footer === undefined ? (
      <DialogActions>
        <DialogDismiss>{alert ? '取消' : '收起'}</DialogDismiss>
      </DialogActions>
    ) : (
      footer
    );
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className={cn(backdropStyle, styles.backdrop)} />
      <BaseDialog.Viewport
        render={<OverlayViewport />}
        className="pointer-events-none fixed inset-0 z-50 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center pt-[max(var(--app-safe-top),1rem)] pr-[max(env(safe-area-inset-right),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] pl-[max(env(safe-area-inset-left),1rem)]"
      >
        <BaseDialog.Popup
          render={<PaperSurface />}
          className={cn(
            'text-ink border-ink-border shadow-paper-panel pointer-events-auto flex max-h-full min-h-0 w-full min-w-0 flex-col border p-4 pb-2 text-base leading-7 wrap-anywhere md:p-5 md:pb-2.5',
            widths[size],
            styles.panel,
          )}
          initialFocus={initialFocus ?? focus}
          finalFocus={finalFocus}
          aria-busy={locked || undefined}
          aria-describedby={alert || description ? bodyId : undefined}
        >
          {headerAction ? (
            <div className="flex shrink-0 items-center justify-between gap-2">
              {headingElement}
              {headerAction}
            </div>
          ) : (
            headingElement
          )}
          <VerticalScroll
            label={alert ? '确认内容' : '弹窗内容'}
            className={cn(
              '-mr-2 flex min-h-0 flex-col',
              title && 'mt-3 md:mt-3.5',
            )}
            viewportClassName="min-h-0 flex-auto"
            contentClassName="pr-2"
          >
            <div id={bodyId}>
              {description && (
                <div className="text-ink-secondary mb-2 text-sm last:mb-0">
                  {description}
                </div>
              )}
              {children}
            </div>
          </VerticalScroll>
          {controls && (
            <footer
              ref={actions}
              className={cn(
                'border-ink-border mt-4 shrink-0 border-t border-dashed pt-1.5',
                styles.footer,
              )}
            >
              {controls}
            </footer>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}

function Surface(props: SurfaceProps) {
  return <DialogPanel {...props} />;
}

function AlertSurface(props: SurfaceProps) {
  return <DialogPanel {...props} alert />;
}

export const Dialog = {
  Root,
  Trigger: BaseDialog.Trigger,
  Portal: BaseDialog.Portal,
  Popup: BaseDialog.Popup,
  Title: BaseDialog.Title,
  Close,
  createHandle: BaseDialog.createHandle,
  Surface,
};
export const AlertDialog = {
  Root: AlertRoot,
  Trigger: BaseAlertDialog.Trigger,
  Close,
  createHandle: BaseAlertDialog.createHandle,
  Surface: AlertSurface,
};

export function DialogActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {children}
    </div>
  );
}
export function DialogDismiss({ children = '收起' }: { children?: ReactNode }) {
  return <Close render={<Button variant="secondary" />}>{children}</Close>;
}
