import { cn } from '@app/lib/cn';
import { Accordion as BaseAccordion } from '@base-ui/react/accordion';
import { Button as BaseButton } from '@base-ui/react/button';
import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible';
import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react';
import styles from './disclosure.module.css';

type TriggerProps<Props> = Omit<Props, 'className' | 'style'> & {
  className?: string;
  icon?: ReactElement | false;
};

function TriggerContent({
  children,
  icon,
}: {
  children: ReactNode;
  icon?: ReactElement | false;
}) {
  return (
    <>
      {icon !== false && (
        <span className={styles.icon} aria-hidden="true">
          {icon ?? <span className={styles.triangle} />}
        </span>
      )}
      <span className={styles.label}>{children}</span>
    </>
  );
}

function CollapsibleTrigger({
  children,
  className,
  icon,
  ...props
}: TriggerProps<ComponentPropsWithRef<typeof BaseCollapsible.Trigger>>) {
  return (
    <BaseCollapsible.Trigger
      {...props}
      className={cn(styles.trigger, className)}
    >
      <TriggerContent icon={icon}>{children}</TriggerContent>
    </BaseCollapsible.Trigger>
  );
}

function AccordionTrigger({
  children,
  className,
  icon,
  ...props
}: TriggerProps<ComponentPropsWithRef<typeof BaseAccordion.Trigger>>) {
  return (
    <BaseAccordion.Trigger {...props} className={cn(styles.trigger, className)}>
      <TriggerContent icon={icon}>{children}</TriggerContent>
    </BaseAccordion.Trigger>
  );
}

export const Collapsible = {
  Root: BaseCollapsible.Root,
  Trigger: CollapsibleTrigger,
  Panel: BaseCollapsible.Panel,
};

export const Accordion = {
  Root: BaseAccordion.Root,
  Item: BaseAccordion.Item,
  Header: BaseAccordion.Header,
  Trigger: AccordionTrigger,
  Panel: BaseAccordion.Panel,
};

export function Disclosure(props: ComponentPropsWithRef<'details'>) {
  return <details {...props} />;
}

export function DisclosureSummary({
  children,
  className,
  icon,
  ...props
}: TriggerProps<ComponentPropsWithRef<'summary'>>) {
  return (
    <summary {...props} className={cn(styles.trigger, className)}>
      <TriggerContent icon={icon}>{children}</TriggerContent>
    </summary>
  );
}

// For content whose visibility is owned by an existing view, such as table rows.
export function DisclosureButton({
  children,
  className,
  icon,
  expanded,
  ...props
}: Omit<
  TriggerProps<ComponentPropsWithRef<typeof BaseButton>>,
  'aria-expanded'
> & {
  expanded: boolean;
}) {
  return (
    <BaseButton
      {...props}
      aria-expanded={expanded}
      className={cn(styles.trigger, className)}
    >
      <TriggerContent icon={icon}>{children}</TriggerContent>
    </BaseButton>
  );
}
