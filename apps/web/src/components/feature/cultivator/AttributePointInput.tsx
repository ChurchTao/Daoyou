import { Input } from '@app/components/design-system/input';
import { AddPoint } from '@app/components/feature/attributes/AttributeAllocation';

const stepButton =
  'size-11 shrink-0 rounded-sm border font-mono disabled:opacity-30 md:size-8';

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
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        aria-label={`减少${label}`}
        disabled={disabled || points === 0}
        className={`${stepButton} border-ink/20`}
        onClick={() => onChange((value) => value - 1)}
      >
        −
      </button>
      <Input
        aria-label={`${label}加点`}
        type="number"
        inputMode="numeric"
        min={0}
        max={Math.max(0, points + remaining)}
        step={1}
        placeholder="0"
        value={points || ''}
        disabled={disabled}
        onValueChange={(nextValue) => {
          const value = Number(nextValue);
          onChange(() => value);
        }}
        className="border-ink/20 h-11 w-16 [appearance:textfield] rounded-sm border bg-transparent px-2 text-center font-mono text-base disabled:opacity-30 md:h-8 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <AddPoint
        label={label}
        disabled={disabled || remaining <= 0}
        className={`${stepButton} border-teal/30 text-teal`}
        add={() => onChange((value) => value + 1)}
      />
    </div>
  );
}
