import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';
import { HorizontalScroll } from './scroll-area';
import styles from './tabs.module.css';

export type TabItem<Value extends string | number = string> = {
  value: Value;
  label: ReactNode;
  disabled?: boolean;
};

function Tab(props: Omit<BaseTabs.Tab.Props, 'className' | 'style'>) {
  return <BaseTabs.Tab {...props} className={styles.item} />;
}

function Option<Value extends string>(
  props: Omit<Toggle.Props<Value>, 'className' | 'style'>,
) {
  return <Toggle {...props} className={styles.item} />;
}

export const Tabs = {
  Root: BaseTabs.Root,
  List: BaseTabs.List,
  Tab,
  Panel: BaseTabs.Panel,
};

export const Options = { Group: ToggleGroup, Item: Option };

export function TabStrip<Value extends string | number>({
  options,
  label,
  className,
}: {
  options: readonly TabItem<Value>[];
  label: string;
  className?: string;
}) {
  return (
    <HorizontalScroll className={className}>
      <Tabs.List activateOnFocus aria-label={label} className={styles.strip}>
        {options.map((option) => (
          <Tabs.Tab
            key={option.value}
            value={option.value}
            disabled={option.disabled}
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
  disabled,
  className,
}: {
  options: readonly TabItem<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <HorizontalScroll className={className}>
      <Options.Group
        disabled={disabled}
        aria-label={label}
        value={[value]}
        onValueChange={([next]) => {
          if (next !== undefined) onValueChange(next);
        }}
        className={styles.strip}
      >
        {options.map((option) => (
          <Options.Item
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </Options.Item>
        ))}
      </Options.Group>
    </HorizontalScroll>
  );
}
