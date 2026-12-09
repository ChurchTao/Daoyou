import { Badge } from '@app/components/design-system/badge';

export function BeastMutationTag({ isMutant }: { isMutant?: boolean }) {
  return isMutant ? (
    <Badge tone="rare" className="shrink-0">
      变异
    </Badge>
  ) : null;
}
