import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import type { ComponentPropsWithRef } from 'react';
import { fieldStyle, type FieldSize } from './field-style';

function Input({
  size,
  ...props
}: Omit<
  ComponentPropsWithRef<typeof BaseCombobox.Input>,
  'className' | 'size' | 'style' | 'render'
> & {
  size?: FieldSize;
}) {
  return <BaseCombobox.Input {...props} className={fieldStyle(size)} />;
}

function Item({
  onPointerDownCapture,
  ...props
}: ComponentPropsWithRef<typeof BaseCombobox.Item>) {
  return (
    <BaseCombobox.Item
      {...props}
      onPointerDownCapture={(event) => {
        onPointerDownCapture?.(event);
        // A cancelled touch pointerdown can suppress the option click in WebKit.
        if (event.pointerType === 'touch') event.preventBaseUIHandler();
      }}
    />
  );
}

export const Combobox = {
  Root: BaseCombobox.Root,
  Input,
  List: BaseCombobox.List,
  Item,
};
