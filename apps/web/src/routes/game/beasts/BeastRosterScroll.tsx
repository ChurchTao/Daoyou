import { InkVerticalScroll } from '@app/components/ui/InkVerticalScroll';
import type { ReactNode } from 'react';

export function BeastRosterScroll({ children }: { children: ReactNode }) {
  return (
    <InkVerticalScroll
      label="灵兽名册"
      className="md:min-h-0 md:flex-1"
      viewportClassName="max-h-60 md:h-full md:max-h-none"
      contentClassName="grid grid-cols-2 gap-1 pr-2 md:grid-cols-1"
    >
      {children}
    </InkVerticalScroll>
  );
}
