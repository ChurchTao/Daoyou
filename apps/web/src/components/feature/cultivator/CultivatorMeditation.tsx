import { GameIcon } from '@app/components/ui/GameIcon';
import { GameImage } from '@app/components/ui/GameImage';
import { cn } from '@app/lib/cn';

export function CultivatorMeditation({
  gender,
  alt = '',
  className,
  sizes = '(min-width: 1024px) 400px, (min-width: 640px) 288px, 224px',
}: {
  gender?: string;
  alt?: string;
  className: string;
  sizes?: string;
}) {
  const icon = `icon:cultivator-${gender === '女' ? 'female' : 'male'}-meditation`;
  const small = GameIcon.resolveSource(icon);
  const large = GameIcon.resolveSource(`${icon}-large`);
  return (
    <GameImage
      src={small}
      srcSet={`${small} 256w, ${large} 1024w`}
      sizes={sizes}
      width={1024}
      height={1024}
      alt={alt}
      draggable={false}
      className={cn('pointer-events-none object-contain select-none', className)}
    />
  );
}
