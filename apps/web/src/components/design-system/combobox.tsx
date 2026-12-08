import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import type { ComponentPropsWithRef } from 'react';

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
  Input: BaseCombobox.Input,
  List: BaseCombobox.List,
  Item,
};
