import { Field as BaseField } from '@base-ui/react/field';
import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';

function Root({
  className,
  ...props
}: Omit<BaseField.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseField.Root
      className={cn(
        'flex min-w-0 flex-col gap-1 data-disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}

function Label({
  className,
  ...props
}: Omit<BaseField.Label.Props, 'className'> & { className?: string }) {
  return (
    <BaseField.Label
      className={cn(
        'text-ink text-sm font-semibold tracking-[0.08em]',
        className,
      )}
      {...props}
    />
  );
}

function Description(props: BaseField.Description.Props) {
  return (
    <BaseField.Description
      className="text-ink-secondary text-xs leading-5"
      {...props}
    />
  );
}

function Error(props: BaseField.Error.Props) {
  return (
    <BaseField.Error className="text-crimson text-xs leading-5" {...props} />
  );
}

export const Field = { Root, Label, Control: BaseField.Control, Description, Error };

interface FieldLayoutProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  className?: string;
  labelClassName?: string;
  children: ReactNode;
}

export function FieldLayout({
  label,
  hint,
  error,
  disabled,
  className,
  labelClassName,
  children,
}: FieldLayoutProps) {
  return (
    <Root
      invalid={error ? true : undefined}
      disabled={disabled}
      className={className}
    >
      {label && <Label className={labelClassName}>{label}</Label>}
      {children}
      {error ? (
        <Error match>{error}</Error>
      ) : (
        hint && <Description>{hint}</Description>
      )}
    </Root>
  );
}
