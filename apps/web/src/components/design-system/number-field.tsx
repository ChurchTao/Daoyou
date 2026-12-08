import { cn } from '@app/lib/cn';
import { NumberField as BaseNumberField } from '@base-ui/react/number-field';

function Group({
  className,
  ...props
}: Omit<BaseNumberField.Group.Props, 'className'> & { className?: string }) {
  return (
    <BaseNumberField.Group
      {...props}
      className={cn(
        'border-ink/20 focus-within:border-crimson inline-flex min-h-11 max-w-full items-stretch border data-disabled:opacity-60',
        className,
      )}
    />
  );
}

function Input({
  className,
  ...props
}: Omit<BaseNumberField.Input.Props, 'className'> & { className?: string }) {
  return (
    <BaseNumberField.Input
      {...props}
      className={cn(
        'border-ink/20 w-[5ch] min-w-0 border-x bg-transparent px-1 text-center font-mono focus:outline-none',
        className,
      )}
    />
  );
}

const stepStyle =
  'text-ink-secondary focus-visible:outline-crimson min-w-10 shrink-0 cursor-pointer focus-visible:outline-2 disabled:cursor-default disabled:opacity-50';

function Decrement(props: BaseNumberField.Decrement.Props) {
  return (
    <BaseNumberField.Decrement {...props} className={stepStyle}>
      −
    </BaseNumberField.Decrement>
  );
}

function Increment(props: BaseNumberField.Increment.Props) {
  return (
    <BaseNumberField.Increment {...props} className={stepStyle}>
      +
    </BaseNumberField.Increment>
  );
}

export const NumberField = {
  Root: BaseNumberField.Root,
  Group,
  Input,
  Decrement,
  Increment,
};
