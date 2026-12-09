import { NumberField as BaseNumberField } from '@base-ui/react/number-field';
import { fieldSurface } from './field-style';

function Group(props: Omit<BaseNumberField.Group.Props, 'className'>) {
  return (
    <BaseNumberField.Group
      {...props}
      className={`${fieldSurface} inline-flex min-h-11 max-w-full items-stretch data-disabled:opacity-60`}
    />
  );
}

function Input(props: Omit<BaseNumberField.Input.Props, 'className'>) {
  return (
    <BaseNumberField.Input
      {...props}
      className="text-ink placeholder:text-ink/55 w-[5ch] min-w-0 bg-transparent px-1 text-center font-mono text-base focus:outline-none"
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

export const AttributeNumberField = {
  ...NumberField,
  Group: (props: Omit<BaseNumberField.Group.Props, 'className'>) => (
    <BaseNumberField.Group
      {...props}
      className="border-ink/20 focus-within:border-crimson inline-flex min-h-11 max-w-full items-stretch border data-disabled:opacity-60"
    />
  ),
  Input: (props: Omit<BaseNumberField.Input.Props, 'className'>) => (
    <BaseNumberField.Input
      {...props}
      className="border-ink/20 w-[5ch] min-w-0 border-x bg-transparent px-1 text-center font-mono focus:outline-none"
    />
  ),
};
