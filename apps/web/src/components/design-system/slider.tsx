import { cn } from '@app/lib/cn';
import { Slider } from '@base-ui/react/slider';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';
import styles from './slider.module.css';

function position(index: number, count: number) {
  return `${(100 * index) / Math.max(1, count - 1)}%`;
}

function Control({
  children,
  count = 0,
  low = 0,
  high = 0,
}: {
  children: ReactNode;
  count?: number;
  low?: number;
  high?: number;
}) {
  return (
    <Slider.Control className={styles.control}>
      <Slider.Track className="bg-ink/25 h-0.5 w-full">
        <Slider.Indicator className="bg-current" />
        {Array.from({ length: count }, (_, i) => (
          <span
            key={i}
            aria-hidden
            className={cn(
              'pointer-events-none absolute top-1/2 size-[5px] -translate-1/2 rounded-full',
              i >= low && i <= high ? 'bg-current' : 'bg-ink/35',
            )}
            style={{ left: position(i, count) }}
          />
        ))}
      </Slider.Track>
      {children}
    </Slider.Control>
  );
}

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
  const index = Math.max(0, values.indexOf(value));
  const inactive = disabled || values.length < 2;
  const labels = useRef<HTMLDivElement>(null);
  const [dense, setDense] = useState(false);
  useEffect(() => {
    const element = labels.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setDense(entry.contentRect.width < (values.length - 1) * 44);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [values.length]);
  function select(nextIndex: number) {
    const next = values[nextIndex];
    if (!inactive && next !== undefined) onValueChange(next);
  }
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span>{label}</span>
        <output className={inactive ? 'text-ink-secondary' : 'text-crimson'}>
          <span className="font-mono text-lg">{value}</span> {unit}
        </output>
      </div>
      <Slider.Root
        min={0}
        max={Math.max(1, values.length - 1)}
        step={1}
        value={index}
        disabled={inactive}
        onValueChange={select}
      >
        <Control count={values.length} high={index}>
          <Slider.Thumb
            aria-label={label}
            getAriaValueText={(_, i) => `${values[i] ?? value}${unit ?? ''}`}
            className={styles.thumb}
          />
        </Control>
      </Slider.Root>
      <div ref={labels} className={styles.labels}>
        {dense ? (
          <div className="-mx-[22px] flex justify-between">
            <Button
              variant="secondary"
              disabled={inactive || index === 0}
              onClick={() => select(index - 1)}
            >
              上一档
            </Button>
            <Button
              variant="secondary"
              disabled={inactive || index === values.length - 1}
              onClick={() => select(index + 1)}
            >
              下一档
            </Button>
          </div>
        ) : (
          values.map((node, i) => (
            <Button
              key={node}
              variant="icon"
              aria-label={`选择${node}${unit ?? ''}`}
              aria-pressed={node === value}
              disabled={inactive}
              onClick={() => select(i)}
              style={{ left: position(i, values.length) }}
              className="aria-pressed:text-crimson absolute size-11 -translate-x-1/2 px-0 font-mono text-sm underline-offset-4 aria-pressed:font-semibold aria-pressed:underline"
            >
              {node}
            </Button>
          ))
        )}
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
  const last = options.length - 1;
  const merged = min === max;
  // Only a new gesture starting on joined thumbs may choose either direction.
  const [joinedDuringDrag, setJoinedDuringDrag] = useState(false);
  const summary =
    min === 0 && max === last
      ? '不限'
      : merged
        ? `仅${options[min]}`
        : `${options[min]} 至 ${options[max]}`;
  return (
    <Slider.Root
      min={0}
      max={Math.max(1, last)}
      step={1}
      minStepsBetweenValues={0}
      thumbCollisionBehavior={merged && !joinedDuringDrag ? 'swap' : 'none'}
      value={[min, max]}
      disabled={options.length < 2}
      onValueChange={([low, high]) => {
        if (low === undefined || high === undefined) return;
        setJoinedDuringDrag(low === high);
        onValueChange(low, high);
      }}
      onValueCommitted={() => setJoinedDuringDrag(false)}
      className={cn(styles.range, className)}
      data-merged={merged || undefined}
    >
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}范围</span>
        <output className="text-crimson font-semibold">{summary}</output>
      </div>
      <Control count={options.length} low={min} high={max}>
        {['下限', '上限'].map((bound, i) => (
          <Slider.Thumb
            key={bound}
            index={i}
            aria-label={`${label}${bound}`}
            getAriaValueText={(_, value) => options[value] ?? ''}
            className={styles.thumb}
          />
        ))}
      </Control>
      <div aria-hidden className={styles.grades}>
        {options.map((option, i) => (
          <span
            key={option}
            style={{ left: position(i, options.length) }}
            className={cn(
              'absolute -translate-x-1/2 text-xs whitespace-nowrap',
              i === min || i === max
                ? 'text-crimson font-semibold'
                : 'text-ink-secondary',
            )}
          >
            {option[0]}
            <span>{option.slice(1)}</span>
          </span>
        ))}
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
      max={max > min ? max : min + step}
      step={step}
      value={value}
      onValueChange={onValueChange}
      disabled={max <= min}
      className={className}
    >
      <Control>
        <Slider.Thumb
          aria-label={label}
          aria-labelledby={labelledBy}
          getAriaValueText={
            formatValue ? (_, next) => formatValue(next) : undefined
          }
          className={styles.thumb}
        />
      </Control>
    </Slider.Root>
  );
}
