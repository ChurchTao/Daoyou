import { Badge } from '@app/components/design-system/badge';
import { cn } from '@app/lib/cn';
import { getPillAppearanceColorClass } from '@daoyou/game-rules/alchemy';
import type { PillDetailGroup, PillDisplayModel } from './pillDisplayModel';

type PillAppearanceDisplay = NonNullable<PillDisplayModel['appearance']>;

export function PillAppearanceMark({
  appearance,
  className,
}: {
  appearance?: PillAppearanceDisplay;
  className?: string;
}) {
  if (!appearance) return null;

  return (
    <span
      className={cn(
        'relative inline-flex max-w-full text-sm leading-none font-semibold',
        getPillAppearanceColorClass(appearance.grade),
        className,
      )}
      data-pill-appearance={appearance.grade}
    >
      {appearance.label}
    </span>
  );
}

export function PillKeywordLine({ labels }: { labels: string[] }) {
  if (labels.length === 0) return null;

  return (
    <div className="text-ink-secondary flex flex-wrap gap-x-2 gap-y-1 text-xs">
      {labels.map((label, index) => (
        <Badge
          key={`${label}-${index}`}
          data-pill-keyword={label}
          tone={label.includes('丹毒') ? 'bad' : 'neutral'}
        >
          {label}
        </Badge>
      ))}
    </div>
  );
}

export function PillSummary({ model }: { model: PillDisplayModel }) {
  return (
    <div className="border-ink/10 space-y-2 border border-dashed px-3 py-2 text-left">
      {model.appearance && (
        <div className="flex items-center justify-end">
          <PillAppearanceMark appearance={model.appearance} />
        </div>
      )}
      <div className="text-ink text-sm leading-relaxed font-semibold">
        {model.primaryEffect}
      </div>
      <PillKeywordLine labels={model.keywordLabels} />
    </div>
  );
}

export function PillDetailGroups({ groups }: { groups: PillDetailGroup[] }) {
  return (
    <div className="space-y-3">
      {groups
        .filter((group) => group.lines.length > 0)
        .map((group) => (
          <section key={group.key} className="space-y-1">
            <h3 className="text-ink-secondary text-sm font-semibold tracking-wide">
              {group.title}
            </h3>
            <ul className="list-inside list-disc">
              {group.lines.map((line, index) => (
                <li
                  key={`${group.key}-${line}-${index}`}
                  className="text-ink/75 px-2 py-0.5 leading-relaxed"
                >
                  {line}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

export function PillKeywordBadges({ labels }: { labels: string[] }) {
  if (labels.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {labels.map((label, index) => (
        <Badge key={`${label}-${index}`}>{label}</Badge>
      ))}
    </div>
  );
}
