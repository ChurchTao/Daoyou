import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog } from '@app/components/design-system/dialog';
import { Pagination } from '@app/components/design-system/pagination';
import { OptionStrip } from '@app/components/design-system/tabs';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { ReactNode } from 'react';

import { InventoryFilters } from './InventoryFilters';
import {
  inventoryFilterActive,
  type InventoryFilter,
} from './inventoryFilterModel';

export function CraftInventoryPanel({
  source,
  onSource,
  view,
  loading,
  error,
  filter,
  onFilter,
  kindDisabled = false,
  onPage,
  onReload,
  children,
}: {
  source: 'bag' | 'storage';
  onSource: (source: 'bag' | 'storage') => void;
  view?: InventoryView;
  loading: boolean;
  error?: string;
  filter: InventoryFilter;
  onFilter: (filter: InventoryFilter) => void;
  kindDisabled?: boolean;
  onPage: (page: number) => void;
  onReload: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <OptionStrip
          label="物品位置"
          value={source}
          onValueChange={onSource}
          options={[
            { value: 'bag', label: '储物袋' },
            { value: 'storage', label: '储藏室' },
          ]}
        />
        <div className="text-ink-secondary flex items-center gap-3 text-xs">
          <span className="font-mono whitespace-nowrap">
            {source === 'bag'
              ? `${view?.used ?? '—'} / 40`
              : `${view?.total ?? '—'} 格`}
          </span>
          <Button disabled={loading} onClick={onReload}>
            刷新
          </Button>
        </div>
      </div>
      <InventoryFilters
        trigger={
          <Dialog.Trigger render={<Button />}>
            {inventoryFilterActive(filter) ? '筛选已启用' : '筛选'}
          </Dialog.Trigger>
        }
        value={filter}
        onChange={onFilter}
        kindDisabled={kindDisabled}
      />
      {error ? (
        <ContentState kind="error">{error}</ContentState>
      ) : !view ? (
        <p role="status">正在读取{source === 'bag' ? '储物袋' : '储藏室'}……</p>
      ) : null}
      {children}
      {source === 'storage' && view && view.total > 40 ? (
        <Pagination.Root>
          <Pagination.Previous
            disabled={loading || view.page === 0}
            onClick={() => onPage(view.page - 1)}
          />
          <Pagination.Count>
            {view.page + 1} / {Math.ceil(view.total / 40)}
          </Pagination.Count>
          <Pagination.Next
            disabled={loading || (view.page + 1) * 40 >= view.total}
            onClick={() => onPage(view.page + 1)}
          />
        </Pagination.Root>
      ) : null}
    </div>
  );
}
