import { cn } from '@app/lib/cn';
import type { ComponentPropsWithRef } from 'react';
import { Button } from './button';

type Control = Omit<
  ComponentPropsWithRef<typeof Button>,
  'children' | 'variant'
>;

function Root({
  'aria-label': label = '分页',
  className,
  ...props
}: ComponentPropsWithRef<'nav'>) {
  return (
    <nav
      aria-label={label}
      className={cn(
        'flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm',
        className,
      )}
      {...props}
    />
  );
}

function Previous(props: Control) {
  return (
    <Button
      {...props}
      variant="secondary"
      className={cn('min-h-11', props.className)}
    >
      上一页
    </Button>
  );
}

function Next(props: Control) {
  return (
    <Button
      {...props}
      variant="secondary"
      className={cn('min-h-11', props.className)}
    >
      下一页
    </Button>
  );
}

function Count({ className, ...props }: ComponentPropsWithRef<'span'>) {
  return (
    <span
      aria-live="polite"
      className={cn('text-ink-secondary font-mono tabular-nums', className)}
      {...props}
    />
  );
}

export const Pagination = { Root, Previous, Count, Next };
