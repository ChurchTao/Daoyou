import type { ReactNode } from 'react';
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
  showMaxButton?: boolean;
  allowOutOfRange?: boolean;
  hint?: ReactNode;
  error?: string;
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
  showMaxButton = true,
  allowOutOfRange = true,
  hint,
  error,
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
      allowOutOfRange={allowOutOfRange}
      value={numeric}
      format={{ useGrouping: false, maximumFractionDigits: 12 }}
      onValueChange={(next) => onValueChange(next === null ? '' : String(next))}
    >
      <NumberField.Group
        role="group"
        aria-label={`${label}，最多${max}`}
        aria-invalid={error ? true : undefined}
      >
        <NumberField.Decrement aria-label={`减少${label}`} />
        <NumberField.Input
          aria-label={label}
          max={max}
          aria-invalid={error ? true : undefined}
        />
        <NumberField.Increment aria-label={`增加${label}`} />
        {showMaxButton && (
          <NumberField.Max
            max={max}
            disabled={unavailable || numeric === max}
            onClick={() => onValueChange(String(max))}
          />
        )}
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
