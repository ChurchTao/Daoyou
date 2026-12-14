import { Options } from '@app/components/design-system/tabs';
import { GameIcon } from '@app/components/ui/GameIcon';
import {
  ATLAS_CATEGORY_IDS,
  type AtlasCategory,
} from '@daoyou/game-rules/world/atlas';
import { ATLAS_CATEGORY_STYLE } from './atlasMarkerStyle';

export function AtlasCategoryFilters({
  categories,
  onChange,
  counts,
  orientation,
  className,
}: {
  categories: AtlasCategory[];
  onChange: (value: AtlasCategory[]) => void;
  counts?: ReadonlyMap<AtlasCategory, number>;
  orientation?: 'horizontal' | 'vertical';
  className: string;
}) {
  return (
    <Options.Group<AtlasCategory | 'all'>
      multiple
      aria-label="地点类型，可多选"
      value={categories.length ? categories : ['all']}
      onValueChange={(values) => {
        onChange(
          categories.length && values.includes('all')
            ? []
            : values.filter((value) => value !== 'all'),
        );
      }}
      orientation={orientation}
      className={className}
    >
      <Options.Item value="all">
        <span>全部地点</span>
        {counts && (
          <span className="ml-auto font-mono text-xs">
            {Array.from(counts.values()).reduce(
              (total, count) => total + count,
              0,
            )}
          </span>
        )}
      </Options.Item>
      {ATLAS_CATEGORY_IDS.map((category) => (
        <Options.Item
          key={category}
          value={category}
          disabled={
            counts && !counts.get(category) && !categories.includes(category)
          }
        >
          <GameIcon value={ATLAS_CATEGORY_STYLE[category].icon} />
          <span>{ATLAS_CATEGORY_STYLE[category].name}</span>
          {counts && (
            <span className="ml-auto font-mono text-xs">
              {counts.get(category)}
            </span>
          )}
        </Options.Item>
      ))}
    </Options.Group>
  );
}
