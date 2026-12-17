import { QuantityInput } from '@app/components/design-system/quantity-input';

export function AttributePointInput({
  label,
  points,
  remaining,
  onChange,
  disabled,
}: {
  label: string;
  points: number;
  remaining: number;
  onChange: (update: (points: number) => number) => void;
  disabled: boolean;
}) {
  return (
    <QuantityInput
      label={`${label}加点`}
      min={0}
      max={Math.max(0, points + remaining)}
      value={points}
      disabled={disabled}
      showMaxButton={false}
      allowOutOfRange={false}
      onValueChange={(next) => onChange(() => Math.trunc(Number(next)))}
    />
  );
}
