import { cn } from '@app/lib/cn';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ReactNode } from 'react';

function Surface({
  children,
  container,
}: {
  children: ReactNode;
  container?: BaseMenu.Portal.Props['container'];
}) {
  return (
    <BaseMenu.Portal container={container}>
      <BaseMenu.Positioner align="start" sideOffset={6} className="z-[60]">
        <BaseMenu.Popup className="bg-bgpaper text-ink border-ink-border max-h-(--available-height) w-60 max-w-[calc(100vw-1.5rem)] overflow-auto overscroll-contain border py-1 shadow-lg">
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

const itemStyle =
  'flex min-h-9 cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-left text-sm outline-none data-highlighted:bg-ink/5 data-highlighted:text-crimson data-disabled:cursor-default data-disabled:opacity-60';

function Item({
  className,
  ...props
}: Omit<BaseMenu.Item.Props, 'className'> & { className?: string }) {
  return <BaseMenu.Item {...props} className={cn(itemStyle, className)} />;
}

function RadioItem({ children, ...props }: BaseMenu.RadioItem.Props) {
  return (
    <BaseMenu.RadioItem {...props} className={itemStyle}>
      {children}
      <BaseMenu.RadioItemIndicator aria-hidden>✓</BaseMenu.RadioItemIndicator>
    </BaseMenu.RadioItem>
  );
}

export const Menu = {
  Root: BaseMenu.Root,
  Trigger: BaseMenu.Trigger,
  Item,
  RadioGroup: BaseMenu.RadioGroup,
  RadioItem,
  Surface,
};
