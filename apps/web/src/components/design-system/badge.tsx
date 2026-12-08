import { cn } from '@app/lib/cn';
import type { ComponentPropsWithRef } from 'react';
import { tierColorMap, type Tier } from './badge-colors';

const tones = {
  neutral: 'text-ink-secondary',
  accent: 'text-crimson',
  good: 'text-teal',
  bad: 'text-crimson',
  info: 'text-wood',
};

type BadgeProps = ComponentPropsWithRef<'span'> & { tone?: keyof typeof tones };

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
