import { cn } from '@app/lib/cn';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import styles from './menu.module.css';
import { PaperSurface } from './paper-surface';

function Trigger({
  className,
  ...props
}: Omit<ComponentPropsWithRef<typeof BaseMenu.Trigger>, 'className'> & {
  className?: string;
}) {
  return (
    <BaseMenu.Trigger
      {...props}
      className={cn('data-popup-open:text-crimson', className)}
    />
  );
}

function Surface({
  children,
  container,
  align = 'start',
}: {
  children: ReactNode;
  container?: BaseMenu.Portal.Props['container'];
  align?: 'start' | 'end';
}) {
  return (
    <BaseMenu.Portal container={container}>
      <BaseMenu.Positioner
        align={align}
        sideOffset={8}
        collisionPadding={12}
        collisionAvoidance={{
          side: 'flip',
          align: 'shift',
          fallbackAxisSide: 'none',
        }}
        className="z-[60] data-anchor-hidden:invisible"
      >
        <BaseMenu.Popup
          render={<PaperSurface />}
          className={cn(
            styles.panel,
            'text-ink border-ink-border max-h-(--available-height) w-max overflow-y-auto overscroll-contain border py-1 text-sm leading-5 wrap-anywhere outline-none',
          )}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

const itemStyle = cn(
  styles.item,
  'flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3 py-2 text-left outline-none data-disabled:cursor-default',
);

function Item({
  children,
  note,
  cost,
  ...props
}: Omit<BaseMenu.Item.Props, 'className'> & { note?: string; cost?: boolean }) {
  return (
    <BaseMenu.Item {...props} className={itemStyle}>
      <span className="min-w-0">{children}</span>
      {note && (
        <span
          className={cn(
            'max-w-[66%] text-right text-[13px] leading-5 text-balance',
            cost && !props.disabled ? 'text-crimson' : 'text-ink-secondary',
          )}
        >
          {note}
        </span>
      )}
    </BaseMenu.Item>
  );
}

function RadioItem({ children, ...props }: BaseMenu.RadioItem.Props) {
  return (
    <BaseMenu.RadioItem {...props} className={itemStyle}>
      {children}
      <BaseMenu.RadioItemIndicator
        aria-hidden
        className="size-2 rotate-45 bg-current"
      />
    </BaseMenu.RadioItem>
  );
}

export const Menu = {
  Root: BaseMenu.Root,
  Trigger,
  Item,
  RadioGroup: BaseMenu.RadioGroup,
  RadioItem,
  Surface,
};
