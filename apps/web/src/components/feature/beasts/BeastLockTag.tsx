import { Badge } from '@app/components/design-system/badge';

export function BeastLockTag({ isLocked }: { isLocked?: boolean }) {
  if (!isLocked) return null;
  return (
    <Badge className="shrink-0" title="已锁定，不能融合、寄售、回收或放生">
      已锁定
    </Badge>
  );
}
