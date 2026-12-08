import { cn } from '@app/lib/cn';
import { Accordion as BaseAccordion } from '@base-ui/react/accordion';
import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible';
import type { ComponentPropsWithRef } from 'react';

export const Collapsible = {
  Root: BaseCollapsible.Root,
  Trigger: BaseCollapsible.Trigger,
  Panel: BaseCollapsible.Panel,
};

export const Accordion = {
  Root: BaseAccordion.Root,
  Item: BaseAccordion.Item,
  Header: BaseAccordion.Header,
  Trigger: BaseAccordion.Trigger,
  Panel: BaseAccordion.Panel,
};

export function Disclosure({
  className,
  ...props
}: ComponentPropsWithRef<'details'>) {
  return <details {...props} className={cn('group/disclosure', className)} />;
}

export function DisclosureSummary({
  className,
  ...props
}: ComponentPropsWithRef<'summary'>) {
  return (
    <summary
      {...props}
      className={cn(
        'focus-visible:outline-crimson cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2',
        className,
      )}
    />
  );
}

export function DisclosureTrigger({
  className,
  children,
  ...props
}: Omit<BaseCollapsible.Trigger.Props, 'className'> & { className?: string }) {
  return (
    <Collapsible.Trigger
      {...props}
      className={cn(
        'group focus-visible:outline-crimson inline-flex cursor-pointer items-center gap-2 text-left focus-visible:outline-2',
        className,
      )}
    >
      <span aria-hidden="true" className="group-aria-expanded:rotate-90">
        ▸
      </span>
      <span>{children}</span>
    </Collapsible.Trigger>
  );
}
