import { Badge } from '@app/components/design-system/badge';

export function BeastMutationTag({ isMutant }: { isMutant?: boolean }) {
  return isMutant ? (
    <Badge className="shrink-0 text-xs text-violet-600">变异</Badge>
  ) : null;
}
