import { cn } from '@app/lib/cn';
import { Toolbar as BaseToolbar } from '@base-ui/react/toolbar';

function Root({
  className,
  ...props
}: Omit<BaseToolbar.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseToolbar.Root
      {...props}
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1',
        className,
      )}
    />
  );
}

function ToolbarButton({
  className,
  ...props
}: Omit<BaseToolbar.Button.Props, 'className'> & { className?: string }) {
  return (
    <BaseToolbar.Button {...props} className={cn('min-h-11', className)} />
  );
}

export const Toolbar = {
  Root,
  Button: ToolbarButton,
};
