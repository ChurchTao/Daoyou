import {
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type Ref,
} from 'react';
import { useOverlayViewport } from '@app/lib/hooks/useOverlayViewport';

export function OverlayViewport({
  ref,
  ...props
}: ComponentPropsWithoutRef<'div'> & { ref?: Ref<HTMLDivElement> }) {
  const node = useRef<HTMLDivElement>(null);
  useOverlayViewport(node, true);
  useLayoutEffect(() => {
    if (!ref) return;
    if (typeof ref === 'function') {
      const restore = ref(node.current);
      return typeof restore === 'function'
        ? restore
        : () => {
            ref(null);
          };
    }
    ref.current = node.current;
    return () => {
      ref.current = null;
    };
  }, [ref]);
  return <div {...props} ref={node} />;
}

export const backdropStyle = 'fixed inset-0 z-50 bg-black/30 dark:bg-black/55';
