import { cn } from '@app/lib/cn';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';
import { HorizontalScroll } from './scroll-area';

const tabStyle =
  'focus-visible:outline-crimson shrink-0 cursor-pointer border-b-2 border-transparent px-1 pb-2 text-base text-ink-secondary transition-colors hover:text-ink focus-visible:outline-2 data-active:border-crimson data-active:font-semibold data-active:text-crimson';
export type TabItem<Value extends string = string> = {
  value: Value;
  label: ReactNode;
};

export const Tabs = {
  Root: BaseTabs.Root,
  List: BaseTabs.List,
  Tab: BaseTabs.Tab,
  Panel: BaseTabs.Panel,
};

export function TabStrip<Value extends string>({
  options,
  label,
  className,
  compact,
}: {
  options: readonly TabItem<Value>[];
  label: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <HorizontalScroll className={className} scrollButtons>
      <Tabs.List
        activateOnFocus
        aria-label={label}
        className={cn('flex min-w-max', compact ? 'gap-1 sm:gap-4' : 'gap-4')}
      >
        {options.map((option) => (
          <Tabs.Tab
            key={option.value}
            value={option.value}
            className={cn(
              tabStyle,
              compact && 'px-0.5 text-sm sm:px-1 sm:text-base',
            )}
          >
            {option.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </HorizontalScroll>
  );
}

export function OptionStrip<Value extends string>({
  options,
  value,
  onValueChange,
  label = '筛选',
  className,
  compact,
}: {
  options: readonly TabItem<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  label?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <HorizontalScroll className={className} scrollButtons>
      <ToggleGroup
        aria-label={label}
        value={[value]}
        onValueChange={([next]) => {
          if (next !== undefined) onValueChange(next);
        }}
        className={cn('flex min-w-max', compact ? 'gap-1 sm:gap-4' : 'gap-4')}
      >
        {options.map((option) => (
          <Toggle
            key={option.value}
            value={option.value}
            className={cn(
              tabStyle,
              'data-pressed:border-crimson data-pressed:text-crimson data-pressed:font-semibold',
              compact && 'px-0.5 text-sm sm:px-1 sm:text-base',
            )}
          >
            {option.label}
          </Toggle>
        ))}
      </ToggleGroup>
    </HorizontalScroll>
  );
}
