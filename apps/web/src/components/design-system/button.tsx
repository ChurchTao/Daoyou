import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@app/lib/cn';
import AppLink from '@app/components/router/AppLink';
import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';

const buttonStyle = cva(
  'inline-flex items-center px-1.5 py-1 font-sans text-[0.95rem] leading-[1.6] tracking-[0.08em] whitespace-nowrap cursor-pointer no-underline transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson disabled:cursor-not-allowed data-disabled:cursor-not-allowed disabled:opacity-50 data-disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'text-ink hover:text-crimson',
        primary: 'text-crimson font-semibold hover:text-crimson/80',
        secondary: 'text-ink-secondary hover:text-ink',
        outline:
          'border-b border-dashed border-ink/30 text-ink hover:border-crimson/50 hover:text-crimson',
        ghost: 'text-ink-secondary/80 hover:text-ink',
        icon: 'justify-center text-ink hover:text-crimson',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

type Appearance = VariantProps<typeof buttonStyle>;
type ButtonProps = Omit<ComponentPropsWithRef<typeof BaseButton>, 'className'> &
  Appearance & {
    className?: string;
    loading?: boolean;
    loadingLabel?: ReactNode;
  };

export function Button({
  variant,
  loading = false,
  loadingLabel = '处理中……',
  disabled,
  focusableWhenDisabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const labelId = useId();
  const label = loading ? loadingLabel : children;
  return (
    <BaseButton
      {...props}
      disabled={disabled || loading}
      focusableWhenDisabled={focusableWhenDisabled ?? loading}
      aria-busy={loading || undefined}
      aria-labelledby={loading ? labelId : props['aria-labelledby']}
      className={cn(buttonStyle({ variant }), className)}
    >
      {variant !== 'icon' && <span aria-hidden="true">[</span>}
      {loading ? <span id={labelId}>{label}</span> : label}
      {variant !== 'icon' && <span aria-hidden="true">]</span>}
    </BaseButton>
  );
}

type ButtonLinkProps = ComponentPropsWithRef<typeof AppLink> &
  Appearance & { disabled?: boolean };

export function ButtonLink({
  variant,
  className,
  children,
  disabled,
  ...props
}: ButtonLinkProps) {
  if (disabled) {
    return (
      <span
        role="link"
        aria-disabled="true"
        className={cn(
          buttonStyle({ variant }),
          className,
          'cursor-not-allowed opacity-50',
        )}
      >
        <span aria-hidden="true">[</span>
        {children}
        <span aria-hidden="true">]</span>
      </span>
    );
  }
  return (
    <AppLink {...props} className={cn(buttonStyle({ variant }), className)}>
      <span aria-hidden="true">[</span>
      {children}
      <span aria-hidden="true">]</span>
    </AppLink>
  );
}
