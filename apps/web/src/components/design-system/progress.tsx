import { cn } from '@app/lib/cn';
import { Meter as BaseMeter } from '@base-ui/react/meter';
import { Progress as BaseProgress } from '@base-ui/react/progress';

const track = 'bg-ink/10 block overflow-hidden';
const trackSizes = {
  thin: 'h-0.5',
  compact: 'h-[3px]',
  regular: 'h-1',
  thick: 'h-1.5',
};
const indicator = 'block h-full bg-current';

type BarAppearance = {
  className?: string;
  size?: keyof typeof trackSizes;
};

export function Progress({
  className,
  size = 'regular',
  ...props
}: Omit<BaseProgress.Root.Props, 'className' | 'children' | 'value'> &
  BarAppearance & {
    value: number;
  }) {
  return (
    <BaseProgress.Root
      {...props}
      render={<span />}
      className={cn('text-teal block', className)}
    >
      <BaseProgress.Track
        render={<span />}
        className={cn(track, trackSizes[size])}
      >
        <BaseProgress.Indicator render={<span />} className={indicator} />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}

export function Meter({
  className,
  size = 'regular',
  ...props
}: Omit<BaseMeter.Root.Props, 'className' | 'children'> & BarAppearance) {
  return (
    <BaseMeter.Root
      {...props}
      render={<span />}
      className={cn('text-resource-hp block', className)}
    >
      <BaseMeter.Track
        render={<span />}
        className={cn(track, trackSizes[size])}
      >
        <BaseMeter.Indicator render={<span />} className={indicator} />
      </BaseMeter.Track>
    </BaseMeter.Root>
  );
}
