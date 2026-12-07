import type { CapErrorEvent, CapSolveEvent, CapWidget } from 'cap-widget';
import type { DetailedHTMLProps, HTMLAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'cap-widget': DetailedHTMLProps<HTMLAttributes<CapWidget>, CapWidget> & {
        onsolve: (event: CapSolveEvent) => void;
        onreset?: () => void;
        onerror: (event: CapErrorEvent) => void;
      };
    }
  }
}
