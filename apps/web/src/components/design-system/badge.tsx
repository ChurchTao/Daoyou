import { cn } from '@app/lib/cn';
import type { ComponentPropsWithRef } from 'react';
import { tierColorMap, type Tier } from './badge-colors';

const tones = {
  neutral: 'text-ink-secondary',
  accent: 'text-crimson',
  good: 'text-teal',
  bad: 'text-crimson',
  info: 'text-wood',
  rare: 'text-tier-xian',
};

export type BadgeTone = keyof typeof tones;
export type BadgeText = { text: string; tone?: BadgeTone };

type BadgeProps = ComponentPropsWithRef<'span'> & { tone?: BadgeTone };

export function Badge({
  className,
  tone = 'neutral',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      {...props}
      className={cn(
        'inline-flex items-baseline text-xs leading-5',
        tones[tone],
        className,
      )}
    >
      <span aria-hidden="true">「</span>
      {children}
      <span aria-hidden="true">」</span>
    </span>
  );
}

export function StatusLabel({
  className,
  tone = 'neutral',
  size = 'md',
  ...props
}: BadgeProps & { size?: 'sm' | 'md' }) {
  return (
    <span
      {...props}
      className={cn(
        'inline-block',
        size === 'sm' ? 'text-[10px] leading-4' : 'text-xs leading-5',
        tones[tone],
        className,
      )}
    />
  );
}

export function CountBadge({
  className,
  count,
  max = 99,
  ...props
}: Omit<ComponentPropsWithRef<'span'>, 'children'> & {
  count: number;
  max?: number;
}) {
  if (count <= 0) return null;

  return (
    <span
      {...props}
      className={cn(
        'bg-crimson/10 text-crimson inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-xs leading-5 font-semibold whitespace-nowrap',
        className,
      )}
    >
      {count > max ? `${max}+` : count}
    </span>
  );
}

export function TierBadge({
  tier,
  className,
  children,
  ...props
}: ComponentPropsWithRef<'span'> & { tier?: Tier }) {
  return (
    <span
      {...props}
      className={cn('inline-flex items-baseline gap-0.5', className)}
    >
      {tier && <Badge className={tierColorMap[tier]}>{tier}</Badge>}
      {children}
    </span>
  );
}
