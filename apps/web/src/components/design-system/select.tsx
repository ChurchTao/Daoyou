import { Select as BaseSelect } from '@base-ui/react/select';
import { cn } from '@app/lib/cn';
import { FieldLayout } from './field';
import { fieldStyle, type FieldAppearance } from './field-style';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';

const popupStyle =
  'bg-bgpaper text-ink border-ink-border max-h-[min(18rem,var(--available-height))] w-max min-w-(--anchor-width) max-w-[min(20rem,calc(100vw-1.5rem))] overflow-auto overscroll-contain rounded-sm border p-1 text-sm shadow-lg';
const optionStyle =
  'flex min-h-10 cursor-pointer items-center justify-between gap-3 px-2 py-1.5 outline-none data-highlighted:bg-ink/5 data-highlighted:outline-crimson/45 data-highlighted:-outline-offset-1 data-highlighted:outline data-selected:text-crimson data-disabled:cursor-not-allowed data-disabled:opacity-50';

function Popup({
  children,
  align = 'start',
}: {
  children: ReactNode;
  align?: 'start' | 'end';
}) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        align={align}
        sideOffset={4}
        alignItemWithTrigger={false}
        className="z-[60]"
      >
        <BaseSelect.Popup className={popupStyle}>
          <BaseSelect.List>{children}</BaseSelect.List>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

function Item({ children, ...props }: BaseSelect.Item.Props) {
  return (
    <BaseSelect.Item {...props} className={optionStyle}>
      <BaseSelect.ItemText className="min-w-0 wrap-anywhere">
        {children}
      </BaseSelect.ItemText>
      <BaseSelect.ItemIndicator aria-hidden>✓</BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

export const Select = {
  Root: BaseSelect.Root,
  Trigger: BaseSelect.Trigger,
  Value: BaseSelect.Value,
  Label: BaseSelect.Label,
  Item,
  Surface: Popup,
};

interface OptionProps {
  value?: string | number;
  children: ReactNode;
  disabled?: boolean;
}

function optionLabel(content: ReactNode): string {
  return Children.toArray(content)
    .filter((part) => typeof part === 'string' || typeof part === 'number')
    .join('');
}

function optionItems(children: ReactNode): { value: string; label: string }[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionProps>(child)) return [];
    if (child.type === Fragment) return optionItems(child.props.children);
    const label = optionLabel(child.props.children);
    return [{ value: String(child.props.value ?? label), label }];
  });
}

export function SelectOption({ value, children, disabled }: OptionProps) {
  return (
    <Item value={String(value ?? optionLabel(children))} disabled={disabled}>
      {children}
    </Item>
  );
}

type SelectFieldProps = Omit<
  BaseSelect.Root.Props<string>,
  'children' | 'onValueChange' | 'value' | 'defaultValue'
> &
  FieldAppearance & {
    children: ReactNode;
    value?: string | number | null;
    defaultValue?: string | number | null;
    onValueChange?: (value: string) => void;
    label?: ReactNode;
    hint?: ReactNode;
    error?: ReactNode;
    labelClassName?: string;
    containerClassName?: string;
    className?: string;
    'aria-label'?: string;
    'aria-describedby'?: string;
  };

export function SelectField({
  children,
  value,
  defaultValue,
  onValueChange,
  variant,
  size,
  label,
  hint,
  error,
  containerClassName,
  labelClassName,
  className,
  id,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  ...props
}: SelectFieldProps) {
  return (
    <FieldLayout
      {...{ hint, error, label, labelClassName }}
      disabled={props.disabled}
      className={containerClassName}
    >
      <BaseSelect.Root
        {...props}
        value={value == null ? value : String(value)}
        defaultValue={
          defaultValue == null ? defaultValue : String(defaultValue)
        }
        id={id}
        items={optionItems(children)}
        onValueChange={(value) => {
          if (value !== null) onValueChange?.(value);
        }}
      >
        <BaseSelect.Trigger
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          className={cn(
            fieldStyle({ variant, size }),
            'flex cursor-pointer items-center justify-between gap-2 text-left',
            className,
          )}
        >
          <BaseSelect.Value className="truncate" />
          <BaseSelect.Icon aria-hidden>⌄</BaseSelect.Icon>
        </BaseSelect.Trigger>
        <Popup>{children}</Popup>
      </BaseSelect.Root>
    </FieldLayout>
  );
}

interface CompactSelectProps {
  label: string;
  value: string;
  items: readonly { value: string; label: string; disabled?: boolean }[];
  onValueChange: (value: string) => void;
  compactLabel?: string;
  align?: 'start' | 'end';
  disabled?: boolean;
  showLabel?: boolean;
  hint?: string;
  error?: string;
}

export function CompactSelect({
  label,
  value,
  items,
  onValueChange,
  compactLabel,
  align,
  disabled,
  showLabel,
  hint,
  error,
}: CompactSelectProps) {
  const selected = items.find((item) => item.value === value);
  return (
    <FieldLayout
      label={showLabel ? label : undefined}
      hint={hint}
      error={error}
      className="items-start"
    >
      <BaseSelect.Root
        value={value}
        items={items}
        disabled={disabled || !items.some((item) => !item.disabled)}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next);
        }}
      >
        <BaseSelect.Trigger
          aria-label={label}
          className="group text-ink hover:text-crimson focus-visible:outline-crimson inline-flex min-h-11 max-w-full min-w-11 cursor-pointer items-center rounded-sm px-0.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="flex min-w-0 items-center gap-1 border-b border-ink-border pb-1 group-data-popup-open:border-crimson group-data-popup-open:text-crimson @min-[28rem]:gap-2">
            <BaseSelect.Value
              className={cn(
                'truncate',
                compactLabel && 'hidden @min-[28rem]:inline',
              )}
            >
              {selected?.label ?? label}
            </BaseSelect.Value>
            {compactLabel && (
              <span className="max-w-[4em] truncate @min-[28rem]:hidden">
                {compactLabel}
              </span>
            )}
            <BaseSelect.Icon aria-hidden>⌄</BaseSelect.Icon>
          </span>
        </BaseSelect.Trigger>
        <Popup align={align}>
          {items.map((item) => (
            <Item key={item.value} value={item.value} disabled={item.disabled}>
              {item.label}
            </Item>
          ))}
        </Popup>
      </BaseSelect.Root>
    </FieldLayout>
  );
}
