import { cn } from '@app/lib/cn';
import { NumberField } from '@base-ui/react/number-field';
import type { ReactNode } from 'react';
import { Button } from './button';
import { FieldLayout } from './field';
import { CONTROL_HEIGHTS } from './field-style';

export interface QuantityInputProps {
  label: string;
  value: string | number;
  onValueChange: (value: string) => void;
  max: number;
  min?: number;
  disabled?: boolean;
  size?: keyof typeof CONTROL_HEIGHTS;
  showLabel?: boolean;
  fullWidth?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  containerClassName?: string;
  labelClassName?: string;
  id?: string;
}

export function QuantityInput({
  label,
  value,
  onValueChange,
  min = 1,
  max,
  disabled = false,
  size = 'sm',
  showLabel = false,
  fullWidth = false,
  hint,
  error,
  className,
  containerClassName,
  labelClassName,
  id,
}: QuantityInputProps) {
  const numeric =
    value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  const unavailable = disabled || max < min;
  const stepButton = cn(
    'text-ink-secondary flex h-full shrink-0 cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:outline-crimson disabled:cursor-default disabled:opacity-50',
    size === 'sm' ? 'w-8' : size === 'lg' ? 'w-10' : 'w-9',
  );
  const control = (
    <NumberField.Root
      id={id}
      min={min}
      max={Math.max(min, max)}
      step={1}
      disabled={unavailable}
      allowOutOfRange
      value={numeric}
      format={{ useGrouping: false, maximumFractionDigits: 12 }}
      onValueChange={(next) => onValueChange(next === null ? '' : String(next))}
    >
      <NumberField.Group
        role="group"
        aria-label={`${label}，最多${max}`}
        className={cn(
          'border-ink/20 focus-within:border-crimson items-center border text-base',
          fullWidth ? 'flex w-full' : 'inline-flex max-w-full',
          CONTROL_HEIGHTS[size],
          unavailable && 'opacity-60',
          className,
        )}
      >
        <NumberField.Decrement
          aria-label={`减少${label}`}
          className={stepButton}
        >
          −
        </NumberField.Decrement>
        <NumberField.Input
          aria-label={label}
          inputMode="numeric"
          aria-invalid={error ? true : undefined}
          style={
            fullWidth
              ? undefined
              : { width: `${Math.max(3, String(max).length + 1)}ch` }
          }
          className={cn(
            'border-ink/20 h-full w-auto min-w-0 border-x bg-transparent text-center font-mono focus:outline-none',
            fullWidth && 'flex-1',
          )}
        />
        <NumberField.Increment
          aria-label={`增加${label}`}
          className={stepButton}
        >
          +
        </NumberField.Increment>
        <Button
          variant="icon"
          aria-label={`设为最多${max}`}
          disabled={unavailable || numeric === max}
          onClick={() => onValueChange(String(max))}
          className="border-ink/20 h-full shrink-0 border-l px-1.5"
        >
          最多
        </Button>
      </NumberField.Group>
    </NumberField.Root>
  );
  return showLabel || hint || error ? (
    <FieldLayout
      label={showLabel ? label : undefined}
      {...{ hint, error, labelClassName }}
      disabled={unavailable}
      className={containerClassName}
    >
      {control}
    </FieldLayout>
  ) : (
    control
  );
}
