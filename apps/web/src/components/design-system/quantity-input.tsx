import type { ReactNode } from 'react';
import { Button } from './button';
import { FieldLayout } from './field';
import { NumberField } from './number-field';

export interface QuantityInputProps {
  label: string;
  value: string | number;
  onValueChange: (value: string) => void;
  max: number;
  min?: number;
  disabled?: boolean;
  showLabel?: boolean;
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
  showLabel = false,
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
        className={className}
      >
        <NumberField.Decrement aria-label={`减少${label}`} />
        <NumberField.Input
          aria-label={label}
          inputMode="numeric"
          aria-invalid={error ? true : undefined}
          style={{ width: `${Math.max(5, String(max).length + 1)}ch` }}
        />
        <NumberField.Increment aria-label={`增加${label}`} />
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
