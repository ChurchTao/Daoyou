import { cn } from '@app/lib/cn';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { InkField } from './InkField';

export interface InkDropdownSelectProps {
  label: string;
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
  mode?: 'native' | 'custom';
  compactLabel?: string;
  align?: 'start' | 'end';
  disabled?: boolean;
  showLabel?: boolean;
  hint?: string;
  error?: string;
}

export function InkDropdownSelect({
  label,
  value,
  options,
  onChange,
  mode = 'native',
  compactLabel,
  align = 'start',
  disabled = false,
  showLabel = false,
  hint,
  error,
}: InkDropdownSelectProps) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const selected = options.findIndex((option) => option.value === value);
  const enabledIndexes = options.flatMap((option, index) =>
    option.disabled ? [] : [index],
  );
  const unavailable = disabled || enabledIndexes.length === 0;
  const firstActive = enabledIndexes.includes(selected)
    ? selected
    : enabledIndexes[0];
  const open = mode === 'custom' && !unavailable && active !== null;

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setActive(null);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useLayoutEffect(() => {
    const panel = list.current;
    const option = active === null ? null : panel?.children.item(active);
    if (!panel || !(option instanceof HTMLElement)) return;
    const bottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop;
    else if (bottom > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = bottom - panel.clientHeight;
  }, [active]);

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setActive(null);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Home':
      case 'End': {
        event.preventDefault();
        const direction = event.key === 'ArrowUp' ? -1 : 1;
        const index =
          event.key === 'Home'
            ? enabledIndexes[0]
            : event.key === 'End'
              ? enabledIndexes[enabledIndexes.length - 1]
              : active === null
                ? firstActive
                : enabledIndexes[
                    Math.max(
                      0,
                      Math.min(
                        enabledIndexes.indexOf(active) + direction,
                        enabledIndexes.length - 1,
                      ),
                    )
                  ];
        setActive(index);
        break;
      }
      case 'Enter':
      case ' ':
        if (active !== null) {
          event.preventDefault();
          choose(active);
        }
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          setActive(null);
        }
        break;
    }
  }

  const face = (
    <span
      aria-hidden="true"
      className={cn(
        'flex min-w-0 items-center border-b px-0.5 pb-1',
        compactLabel ? 'gap-1 @min-[28rem]:gap-2.5' : 'gap-2.5',
        open
          ? 'border-crimson text-crimson'
          : 'border-ink-border group-hover:border-crimson/50',
      )}
    >
      <span
        className={cn('truncate', compactLabel && 'hidden @min-[28rem]:inline')}
      >
        {options[selected]?.label ?? label}
      </span>
      {compactLabel && (
        <span className="max-w-[4em] truncate @min-[28rem]:hidden">
          {compactLabel}
        </span>
      )}
      <span
        aria-hidden="true"
        className={cn(
          'size-1.5 shrink-0 rotate-45 border-r border-b border-current',
          open ? 'translate-y-0.5 rotate-225' : '-translate-y-0.5',
        )}
      />
    </span>
  );
  const control =
    mode === 'native' ? (
      <div
        className={cn(
          'group text-ink hover:text-crimson has-focus-visible:outline-crimson relative inline-flex min-h-11 max-w-full min-w-11 items-center rounded-sm px-0.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2',
          unavailable && 'opacity-50',
        )}
      >
        {face}
        <select
          id={`${listId}-trigger`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          aria-label={label}
          title={options[selected]?.label ?? label}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${listId}-message` : undefined}
          value={value}
          disabled={unavailable}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
      </div>
    ) : (
      <div ref={root} className="relative inline-flex max-w-full min-w-0">
        <button
          type="button"
          id={`${listId}-trigger`}
          role="combobox"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${listId}-message` : undefined}
          aria-haspopup="listbox"
          aria-controls={open ? listId : undefined}
          aria-expanded={open}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          disabled={unavailable}
          className="group text-ink hover:text-crimson focus-visible:outline-crimson inline-flex min-h-11 max-w-full min-w-11 cursor-pointer items-center rounded-sm px-0.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={(event) => {
            event.currentTarget.focus();
            setActive(open ? null : firstActive);
          }}
          onBlur={() => setActive(null)}
          onKeyDown={navigate}
        >
          {face}
        </button>
        {open && (
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={label}
            className={cn(
              'bg-bgpaper border-ink-border text-ink absolute top-full z-10 max-h-[min(15rem,calc(var(--overlay-viewport-height,100dvh)*0.44))] w-max max-w-[min(16rem,calc(100vw-3rem))] min-w-36 overflow-y-auto overscroll-contain rounded-sm border p-0.5 text-sm shadow-lg',
              align === 'end' ? 'end-0' : 'start-0',
            )}
          >
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === selected}
                aria-disabled={option.disabled || undefined}
                className={cn(
                  'flex min-h-11 items-center justify-between gap-4 rounded-xs px-3 py-1.5 wrap-anywhere',
                  option.disabled
                    ? 'cursor-not-allowed opacity-50'
                    : 'hover:bg-ink/5 cursor-pointer',
                  index === selected && 'text-crimson font-semibold',
                  index === active &&
                    'bg-ink/5 outline-crimson/45 outline -outline-offset-1',
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span>{option.label}</span>
                {index === selected && <span aria-hidden="true">✓</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  return showLabel || hint || error ? (
    <InkField
      id={`${listId}-trigger`}
      label={showLabel ? label : undefined}
      messageId={`${listId}-message`}
      hint={hint}
      error={error}
      className="items-start"
    >
      {control}
    </InkField>
  ) : (
    control
  );
}
