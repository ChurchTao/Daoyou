import { cn } from '@app/lib/cn';
import { Button } from '@base-ui/react/button';
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { CheckboxGroup } from '@base-ui/react/checkbox-group';
import { Radio as BaseRadio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { Toggle } from '@base-ui/react/toggle';
import type { MouseEventHandler, ReactNode } from 'react';

export { CheckboxGroup, RadioGroup };
export const RadioControl = BaseRadio.Root;

export function Switch({
  className,
  ...props
}: Omit<BaseSwitch.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseSwitch.Root
      {...props}
      className={cn(
        'group border-ink/25 bg-ink/5 data-checked:border-crimson/45 data-checked:bg-crimson/15 focus-visible:outline-crimson relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 data-disabled:cursor-default data-disabled:opacity-45',
        className,
      )}
    >
      <BaseSwitch.Thumb className="bg-bgpaper border-ink/30 block size-3.5 translate-x-0.5 rounded-full border shadow-sm transition-transform data-checked:translate-x-4" />
    </BaseSwitch.Root>
  );
}

export function Checkbox({
  className,
  ...props
}: Omit<BaseCheckbox.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseCheckbox.Root
      {...props}
      className={cn(
        'border-ink/35 bg-bgpaper text-crimson data-checked:border-crimson/60 data-indeterminate:border-crimson/60 focus-visible:outline-crimson inline-grid size-4 shrink-0 cursor-pointer place-items-center rounded-xs border text-xs leading-none focus-visible:outline-2 focus-visible:outline-offset-2 data-disabled:cursor-default data-disabled:opacity-50',
        className,
      )}
    >
      <BaseCheckbox.Indicator
        aria-hidden
        className="data-indeterminate:before:content-['−'] [&:not([data-indeterminate])]:before:content-['✓']"
      />
    </BaseCheckbox.Root>
  );
}

export function Radio({
  className,
  ...props
}: Omit<BaseRadio.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseRadio.Root
      {...props}
      className={cn(
        'border-ink/40 bg-bgpaper data-checked:border-crimson focus-visible:outline-crimson inline-grid size-4 shrink-0 cursor-pointer place-items-center rounded-full border focus-visible:outline-2 focus-visible:outline-offset-2 data-disabled:cursor-default data-disabled:opacity-50',
        className,
      )}
    >
      <BaseRadio.Indicator className="bg-crimson size-2 rounded-full" />
    </BaseRadio.Root>
  );
}

type ChoiceProps = {
  children: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  layout?: 'card' | 'inline';
  pressed?: boolean;
  className?: string;
};

export function ChoiceButton({
  layout = 'inline',
  pressed,
  className,
  ...props
}: ChoiceProps) {
  const style = cn(
    'cursor-pointer border font-sans transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson disabled:cursor-not-allowed disabled:opacity-50',
    layout === 'card' ? 'w-full p-4 text-left' : 'px-3 py-1 text-sm',
    pressed
      ? [
          'border-crimson bg-crimson/5',
          layout === 'card' ? 'text-ink' : 'text-crimson',
        ]
      : layout === 'card'
        ? 'border-ink/20 bg-bgpaper text-ink hover:border-crimson/60'
        : 'border-ink/20 text-ink-secondary hover:border-ink/40 hover:text-ink',
    className,
  );
  return pressed === undefined ? (
    <Button {...props} className={style} />
  ) : (
    <Toggle {...props} pressed={pressed} className={style} />
  );
}
