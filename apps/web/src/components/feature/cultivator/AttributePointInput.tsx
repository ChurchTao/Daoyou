import { AttributeNumberField as NumberField } from '@app/components/design-system/number-field';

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
    <NumberField.Root
      min={0}
      max={Math.max(0, points + remaining)}
      value={points}
      disabled={disabled}
      onValueChange={(next) => onChange(() => Math.trunc(next ?? 0))}
    >
      <NumberField.Group role="group" aria-label={`${label}加点`}>
        <NumberField.Decrement aria-label={`减少${label}`} />
        <NumberField.Input aria-label={`${label}加点`} inputMode="numeric" />
        <NumberField.Increment aria-label={`增加${label}`} />
      </NumberField.Group>
    </NumberField.Root>
  );
}
