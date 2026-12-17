import { Button as BaseButton } from '@base-ui/react/button';
import { NumberField as BaseNumberField } from '@base-ui/react/number-field';
import { fieldSurface, stepperHeight } from './field-style';

function Root(props: Omit<BaseNumberField.Root.Props, 'className' | 'style'>) {
  return <BaseNumberField.Root {...props} className="min-w-0" />;
}

function Group(
  props: Omit<BaseNumberField.Group.Props, 'className' | 'style'>,
) {
  return (
    <BaseNumberField.Group
      {...props}
      className={`${fieldSurface} ${stepperHeight} flex w-fit max-w-full items-stretch data-disabled:opacity-60`}
    />
  );
}

function Input({
  max,
  ...props
}: Omit<BaseNumberField.Input.Props, 'className' | 'style' | 'max'> & {
  max: number;
}) {
  const digits = String(max).length;
  return (
    <BaseNumberField.Input
      {...props}
      inputMode="numeric"
      className="text-ink placeholder:text-ink/55 bg-transparent px-1 text-center font-mono text-base leading-6 focus:outline-none"
      style={{
        width: `${Math.max(5, digits + 1)}ch`,
        minWidth: `${Math.min(5, digits + 1)}ch`,
      }}
    />
  );
}

const actionStyle =
  'text-ink-secondary enabled:hover:text-crimson focus-visible:outline-crimson grid place-items-center self-stretch p-0 font-sans text-base leading-none cursor-pointer focus-visible:outline-2 disabled:cursor-default disabled:opacity-50';

// 两条笔画共用同一格的中心，避免不同字体的加减号基线偏移。
const stepStyle = `${actionStyle} w-10 min-w-7 before:col-start-1 before:row-start-1 before:h-px before:w-[11px] before:bg-current`;

function Decrement(
  props: Omit<
    BaseNumberField.Decrement.Props,
    'className' | 'style' | 'children'
  >,
) {
  return <BaseNumberField.Decrement {...props} className={stepStyle} />;
}

function Increment(
  props: Omit<
    BaseNumberField.Increment.Props,
    'className' | 'style' | 'children'
  >,
) {
  return (
    <BaseNumberField.Increment
      {...props}
      className={`${stepStyle} after:col-start-1 after:row-start-1 after:h-[11px] after:w-px after:bg-current`}
    />
  );
}

function Max({
  max,
  disabled,
  onClick,
}: {
  max: number;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <BaseButton
      type="button"
      aria-label={`设为最多${max}`}
      disabled={disabled}
      onClick={onClick}
      className={`${actionStyle} min-w-11 shrink-0 whitespace-nowrap`}
    >
      最多
    </BaseButton>
  );
}

export const NumberField = { Root, Group, Input, Decrement, Increment, Max };
