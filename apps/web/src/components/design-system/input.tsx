import { Input as BaseInput } from '@base-ui/react/input';
import { cn } from '@app/lib/cn';
import { Field, FieldLayout } from './field';
import { fieldStyle, type FieldAppearance } from './field-style';
import type { ComponentPropsWithRef, ReactNode } from 'react';

type InputProps = Omit<
  ComponentPropsWithRef<typeof BaseInput>,
  'size' | 'className'
> &
  FieldAppearance & { className?: string };

export function Input({
  variant,
  size,
  className,
  type,
  ...props
}: InputProps) {
  return (
    <BaseInput
      {...props}
      type={type}
      className={cn(
        fieldStyle({ variant, size }),
        type === 'number' &&
          'font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
        className,
      )}
    />
  );
}

type TextareaProps = Omit<ComponentPropsWithRef<'textarea'>, 'size'> &
  FieldAppearance;

export function Textarea({
  variant,
  size,
  className,
  ...props
}: TextareaProps) {
  return (
    <Field.Control
      render={<textarea {...props} />}
      value={props.value}
      defaultValue={props.defaultValue}
      name={props.name}
      id={props.id}
      disabled={props.disabled}
      className={cn(
        fieldStyle({ variant, size }),
        'battle-scroll h-auto resize-y py-2',
        className,
      )}
    />
  );
}

type InputFieldProps = InputProps & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  containerClassName?: string;
  labelClassName?: string;
};

export function InputField({
  label,
  hint,
  error,
  containerClassName,
  labelClassName,
  ...props
}: InputFieldProps) {
  return (
    <FieldLayout
      {...{ label, hint, error, labelClassName }}
      disabled={props.disabled}
      className={containerClassName}
    >
      <Input {...props} />
    </FieldLayout>
  );
}

type TextareaFieldProps = TextareaProps &
  Pick<
    InputFieldProps,
    'label' | 'hint' | 'error' | 'containerClassName' | 'labelClassName'
  >;

export function TextareaField({
  label,
  hint,
  error,
  containerClassName,
  labelClassName,
  ...props
}: TextareaFieldProps) {
  return (
    <FieldLayout
      {...{ label, hint, error, labelClassName }}
      disabled={props.disabled}
      className={containerClassName}
    >
      <Textarea {...props} className={cn('min-h-24', props.className)} />
    </FieldLayout>
  );
}
