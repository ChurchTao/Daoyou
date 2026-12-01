import {
  CultivatorAvatar,
  type CultivatorPortrait,
} from '../cultivator/CultivatorAvatar';

export function PartyPortrait({
  member,
  className,
}: {
  member: CultivatorPortrait;
  className: string;
}) {
  return <CultivatorAvatar {...member} className={className} decorative />;
}
