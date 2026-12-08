import { cn } from '@app/lib/cn';
import { Slider } from '@base-ui/react/slider';
import { Button } from './button';

const thumbStyle =
  'border-crimson bg-bgpaper size-6 rounded-full border-2 shadow-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-crimson';
const trackStyle = 'bg-ink/20 h-px w-full';
const indicatorStyle = 'bg-crimson h-0.5';
const controlStyle = 'relative flex h-11 touch-none items-center';

export function NodeSlider({
  label,
  values,
  value,
  onValueChange,
  disabled = false,
  unit,
}: {
  label: string;
  values: readonly number[];
  value: number;
  onValueChange: (value: number) => void;
  disabled?: boolean;
  unit?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-3 text-sm">
        <span>{label}</span>
        <output className="text-crimson">
          <span className="font-mono text-xl">{value}</span> {unit}
        </output>
      </div>
      <Slider.Root
        min={0}
        max={Math.max(1, values.length - 1)}
        step={1}
        value={Math.max(0, values.indexOf(value))}
        disabled={disabled || values.length < 2}
        onValueChange={(index) => {
          const next = values[index];
          if (next !== undefined) onValueChange(next);
        }}
      >
        <Slider.Control className={cn(controlStyle, 'mx-5')}>
          <Slider.Track className={trackStyle}>
            <Slider.Indicator className={indicatorStyle} />
          </Slider.Track>
          {values.length > 1 && (
            <div
              className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-between"
              aria-hidden
            >
              {values.map((node) => (
                <span
                  key={node}
                  className="border-ink/25 bg-bgpaper size-2 rounded-full border"
                />
              ))}
            </div>
          )}
          <Slider.Thumb
            aria-label={label}
            getAriaValueText={() => `${value}${unit ?? ''}`}
            className={thumbStyle}
          />
        </Slider.Control>
      </Slider.Root>
      <div className="mx-4 flex justify-between">
        {values.map((node) => (
          <Button
            key={node}
            variant="icon"
            aria-label={`选择${node}${unit ?? ''}`}
            aria-pressed={node === value}
            disabled={disabled}
            onClick={() => onValueChange(node)}
            className="aria-pressed:text-crimson min-h-10 font-mono"
          >
            {node}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function RangeSlider({
  label,
  options,
  min,
  max,
  onValueChange,
  className,
}: {
  label: string;
  options: readonly string[];
  min: number;
  max: number;
  onValueChange: (min: number, max: number) => void;
  className?: string;
}) {
  const last = Math.max(1, options.length - 1);
  return (
    <Slider.Root
      min={0}
      max={last}
      step={1}
      minStepsBetweenValues={0}
      thumbCollisionBehavior="none"
      value={[min, max]}
      disabled={options.length < 2}
      onValueChange={([low, high]) => {
        if (low !== undefined && high !== undefined) onValueChange(low, high);
      }}
      className={className}
    >
      <div className="text-ink-secondary flex justify-between gap-3 text-xs">
        <span>
          下限 <strong className="text-ink">{options[min]}</strong>
        </span>
        <span>
          上限 <strong className="text-ink">{options[max]}</strong>
        </span>
      </div>
      <Slider.Control className={controlStyle}>
        <Slider.Track className={trackStyle}>
          <Slider.Indicator className={indicatorStyle} />
        </Slider.Track>
        <Slider.Thumb
          index={0}
          aria-label={`${label}下限`}
          getAriaValueText={(_, value) => options[value] ?? ''}
          className={cn(thumbStyle, min === max && 'ml-[-0.35rem]')}
        />
        <Slider.Thumb
          index={1}
          aria-label={`${label}上限`}
          getAriaValueText={(_, value) => options[value] ?? ''}
          className={cn(thumbStyle, min === max && 'ml-[0.35rem]')}
        />
      </Slider.Control>
      <div
        className="text-ink-secondary flex justify-between text-xs"
        aria-hidden
      >
        <span>{options[0]}</span>
        <span>{options.at(-1)}</span>
      </div>
    </Slider.Root>
  );
}

export function ValueSlider({
  label,
  labelledBy,
  min,
  max,
  step,
  value,
  formatValue,
  onValueChange,
  className,
}: {
  label?: string;
  labelledBy?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  formatValue?: (value: number) => string;
  onValueChange: (value: number) => void;
  className?: string;
}) {
  return (
    <Slider.Root
      min={min}
      max={max}
      step={step}
      value={value}
      onValueChange={onValueChange}
      disabled={max <= min}
      className={className}
    >
      <Slider.Control className={cn(controlStyle, 'mx-3 cursor-pointer')}>
        <Slider.Track className={trackStyle}>
          <Slider.Indicator className={indicatorStyle} />
        </Slider.Track>
        <Slider.Thumb
          aria-label={label}
          aria-labelledby={labelledBy}
          getAriaValueText={
            formatValue ? (_, next) => formatValue(next) : undefined
          }
          className={thumbStyle}
        />
      </Slider.Control>
    </Slider.Root>
  );
}
