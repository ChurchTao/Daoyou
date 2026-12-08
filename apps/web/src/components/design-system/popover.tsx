import { cn } from '@app/lib/cn';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactNode } from 'react';
import { Button } from './button';
import { Collapsible } from './disclosure';

const floatingPanel =
  'bg-bgpaper text-ink border-ink/20 max-h-(--available-height) w-72 max-w-(--available-width) overflow-y-auto overscroll-contain rounded-sm border px-3 py-2.5 text-sm leading-6 wrap-anywhere shadow-lg';

export const Popover = {
  Root: BasePopover.Root,
  Trigger: BasePopover.Trigger,
  Portal: BasePopover.Portal,
  Positioner: BasePopover.Positioner,
  Popup: BasePopover.Popup,
  Close: BasePopover.Close,
  Title: BasePopover.Title,
};

export function InfoPopover({
  label,
  children,
  triggerContent,
  triggerClassName,
  details,
}: {
  label: string;
  children: ReactNode;
  triggerContent?: ReactNode;
  triggerClassName?: string;
  details?: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        render={<Button variant="icon" />}
        aria-label={label}
        openOnHover
        className={cn(
          'text-ink-secondary hover:text-ink hover:bg-ink/5 inline-flex size-9 shrink-0 cursor-help items-center justify-center rounded-full',
          triggerClassName && 'size-auto rounded-none p-0',
          triggerClassName,
        )}
      >
        {triggerContent ?? <span aria-hidden="true">ⓘ</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="z-[70]"
        >
          <Popover.Popup className={floatingPanel}>
            <Popover.Title className="sr-only">{label}</Popover.Title>
            {children}
            {details && (
              <Collapsible.Root className="border-ink/15 mt-2 border-t border-dashed pt-1">
                <Collapsible.Trigger className="text-teal focus-visible:outline-crimson min-h-9 cursor-pointer content-center focus-visible:outline-2">
                  查看具体效果
                </Collapsible.Trigger>
                <Collapsible.Panel>{details}</Collapsible.Panel>
              </Collapsible.Root>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A supplementary visual label for a control that already has an accessible name. */
export function Tooltip({
  label,
  render,
}: {
  label: string;
  render: BaseTooltip.Trigger.Props['render'];
}) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={render} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={8} className="z-[70]">
          <BaseTooltip.Popup className="bg-bgpaper text-ink border-ink/20 rounded-sm border px-2 py-1 text-xs shadow">
            {label}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
