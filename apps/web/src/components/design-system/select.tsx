import { cn } from '@app/lib/cn';
import { Select as BaseSelect } from '@base-ui/react/select';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { FieldLayout } from './field';
import { fieldBackground } from './field-style';
import { PaperSurface } from './paper-surface';

const popupStyle =
  'text-ink border-ink-border shadow-paper-panel max-h-[min(18rem,var(--available-height))] w-max min-w-(--anchor-width) max-w-[min(20rem,calc(100vw-1.5rem))] overflow-auto overscroll-contain border py-0.5 font-sans text-base';
const optionStyle =
  'flex min-h-8 cursor-pointer items-center justify-between gap-2 px-2.5 py-1 leading-5 outline-none pointer-coarse:min-h-10 data-highlighted:bg-ink/8 data-selected:font-semibold data-selected:text-crimson data-disabled:cursor-not-allowed data-disabled:opacity-50';
const triggerSizes = {
  sm: 'min-h-8 px-1 pointer-coarse:min-h-9',
  md: 'min-h-9 px-1.5 pointer-coarse:min-h-10',
};
type SelectSize = keyof typeof triggerSizes;

function Trigger({
  size = 'md',
  children,
  ...props
}: Omit<BaseSelect.Trigger.Props, 'className' | 'render' | 'style'> & {
  size?: SelectSize;
}) {
  return (
    <BaseSelect.Trigger
      {...props}
      className={cn(
        fieldBackground,
        'group text-ink data-popup-open:bg-ink/5 enabled:hover:bg-ink/8 enabled:hover:text-crimson focus-visible:outline-crimson data-placeholder:text-ink-secondary data-popup-open:text-crimson after:bg-ink/35 data-popup-open:after:bg-crimson relative inline-flex w-fit max-w-full min-w-9 cursor-pointer items-center gap-1.5 self-start text-left font-sans text-base leading-5 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px focus-visible:outline focus-visible:outline-offset-1 disabled:cursor-not-allowed disabled:opacity-60',
        triggerSizes[size],
      )}
    >
      {children}
      <BaseSelect.Icon
        aria-hidden
        className="grid size-3 shrink-0 place-items-center"
      >
        <span className="block h-1 w-2 bg-current [clip-path:polygon(0_0,100%_0,50%_100%)] group-data-popup-open:rotate-180" />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

function Popup({ children }: { children: ReactNode }) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        align="start"
        sideOffset={4}
        alignItemWithTrigger={false}
        className="z-[60]"
      >
        <BaseSelect.Popup render={<PaperSurface />} className={popupStyle}>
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
  Trigger,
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
  'children' | 'items' | 'onValueChange' | 'value' | 'defaultValue'
> & {
  children: ReactNode;
  value?: string | number | null;
  defaultValue?: string | number | null;
  onValueChange?: (value: string) => void;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  size?: SelectSize;
  containerClassName?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
};

export function SelectField({
  children,
  value,
  defaultValue,
  onValueChange,
  size,
  label,
  hint,
  error,
  containerClassName,
  id,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  ...props
}: SelectFieldProps) {
  return (
    <FieldLayout
      {...{ hint, error, label }}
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
        <Trigger
          size={size}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
        >
          <BaseSelect.Value className="truncate" />
        </Trigger>
        <Popup>{children}</Popup>
      </BaseSelect.Root>
    </FieldLayout>
  );
}
