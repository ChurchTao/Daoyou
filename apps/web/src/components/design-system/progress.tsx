import { cn } from '@app/lib/cn';
import { Meter as BaseMeter } from '@base-ui/react/meter';
import { Progress as BaseProgress } from '@base-ui/react/progress';
import './progress.css';

const track = 'bg-ink/10 block h-1.5 overflow-hidden';
const indicator = 'block h-full bg-current';

export function Progress({
  className,
  ...props
}: Omit<BaseProgress.Root.Props, 'className' | 'children'> & {
  className?: string;
}) {
  return (
    <BaseProgress.Root
      {...props}
      render={<span />}
      className={cn('text-teal block', className)}
    >
      <BaseProgress.Track render={<span />} className={track}>
        <BaseProgress.Indicator
          render={<span />}
          className={cn(indicator, 'ink-progress-indicator')}
        />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}

export function Meter({
  className,
  ...props
}: Omit<BaseMeter.Root.Props, 'className' | 'children'> & {
  className?: string;
}) {
  return (
    <BaseMeter.Root
      {...props}
      render={<span />}
      className={cn('text-resource-hp block', className)}
    >
      <BaseMeter.Track render={<span />} className={track}>
        <BaseMeter.Indicator render={<span />} className={indicator} />
      </BaseMeter.Track>
    </BaseMeter.Root>
  );
}
