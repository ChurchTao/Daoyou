import { cn } from '@app/lib/cn';
import { Avatar as BaseAvatar } from '@base-ui/react/avatar';

function Root({
  className,
  ...props
}: Omit<BaseAvatar.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseAvatar.Root
      {...props}
      className={cn(
        'bg-ink/5 text-ink-secondary inline-grid size-7 shrink-0 place-items-center overflow-hidden rounded-full text-sm',
        className,
      )}
    />
  );
}

export const Avatar = {
  Root,
  Image: BaseAvatar.Image,
  Fallback: BaseAvatar.Fallback,
};
