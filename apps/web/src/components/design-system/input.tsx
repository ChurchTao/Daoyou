import { cn } from '@app/lib/cn';
import { Input as BaseInput } from '@base-ui/react/input';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Field, FieldLayout } from './field';
import { fieldStyle, type FieldSize } from './field-style';

type InputProps = Omit<
  ComponentPropsWithRef<typeof BaseInput>,
  'size' | 'className' | 'style' | 'render'
> & { size?: FieldSize };

export function Input({ size, type, inputMode, ...props }: InputProps) {
  return (
    <BaseInput
      {...props}
      type={type}
      inputMode={inputMode}
      className={cn(
        fieldStyle(size),
        (type === 'number' ||
          type === 'date' ||
          type === 'datetime-local' ||
          inputMode === 'numeric' ||
          inputMode === 'decimal') &&
          'font-mono',
        type === 'number' &&
          '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
      )}
    />
  );
}

type TextareaProps = Omit<
  ComponentPropsWithRef<'textarea'>,
  'className' | 'style'
> & { size?: FieldSize; resizable?: boolean };

export function Textarea({ size, resizable = true, ...props }: TextareaProps) {
  return (
    <Field.Control
      render={<textarea {...props} />}
      value={props.value}
      defaultValue={props.defaultValue}
      name={props.name}
      id={props.id}
      disabled={props.disabled}
      className={cn(
        fieldStyle(size),
        'battle-scroll',
        props.rows === 1
          ? 'min-h-11 py-[calc((--spacing(11)_-_1lh_-_1px)/2)] pointer-coarse:min-h-11'
          : 'py-1',
        resizable ? 'resize-y' : 'resize-none',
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
      <Textarea rows={3} {...props} />
    </FieldLayout>
  );
}
