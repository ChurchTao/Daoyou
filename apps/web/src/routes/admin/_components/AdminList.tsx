import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Pagination } from '@app/components/design-system/pagination';
import { Children, type ReactNode } from 'react';

type TableProps = {
  label: string;
  headings: ReactNode;
  children: ReactNode;
  loading: boolean;
  error?: string | null;
  retry?: () => void;
  reset?: () => void;
};

export function AdminTable({
  label,
  headings,
  children,
  loading,
  error,
  retry,
  reset,
}: TableProps) {
  return (
    <div className="border-ink/15 overflow-hidden rounded-lg border">
      <table
        aria-label={label}
        className="w-full table-fixed text-left text-sm max-md:block"
      >
        <thead className="bg-paper-2 text-ink-secondary max-md:sr-only">
          <tr className="[&>th]:px-3 [&>th]:py-3">{headings}</tr>
        </thead>
        <tbody className="[&>tr]:border-ink/10 [&>tr]:hover:bg-ink/5 max-md:block md:[&_td]:px-3 md:[&_td]:py-2 [&>tr]:border-t max-md:[&>tr]:grid max-md:[&>tr]:items-center max-md:[&>tr]:gap-2 max-md:[&>tr]:p-3">
          {!loading && !error && children}
        </tbody>
      </table>
      {loading ? (
        <p className="p-4 text-sm" role="status">
          加载中…
        </p>
      ) : error ? (
        <ContentState
          kind="error"
          action={retry && <Button onClick={retry}>重试</Button>}
        >
          {error}
        </ContentState>
      ) : (
        Children.count(children) === 0 &&
        (reset ? (
          <ContentState
            kind="no-results"
            action={<Button onClick={reset}>清除筛选</Button>}
          >
            没有匹配的{label}
          </ContentState>
        ) : (
          <ContentState kind="empty">暂无{label}</ContentState>
        ))
      )}
    </div>
  );
}

/** The page owns queries and each row's mobile grid. Only the list frame and states are shared. */
export function AdminList({
  label,
  headings,
  children,
  loading,
  error,
  retry,
  reset,
  total,
  hasMore,
  page,
  pages,
  onPageChange,
}: TableProps & {
  page: number;
  onPageChange: (page: number) => void;
} & (
    | { total: number; pages: number; hasMore?: never }
    | { total?: never; pages?: never; hasMore: boolean }
  )) {
  const canAdvance = pages === undefined ? hasMore : page < pages;
  return (
    <>
      <AdminTable
        label={label}
        headings={headings}
        loading={loading}
        error={error}
        retry={retry}
        reset={reset}
      >
        {children}
      </AdminTable>
      {!loading && !error && (
        <div className="text-ink-secondary flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            {total === undefined ? '本页' : '共'}{' '}
            <span className="font-mono">
              {total ?? Children.count(children)}
            </span>{' '}
            条
          </span>
          {(page > 1 || canAdvance) && (
            <Pagination.Root>
              <Pagination.Previous
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              />
              <Pagination.Count>
                {pages === undefined ? `第 ${page} 页` : `${page} / ${pages}`}
              </Pagination.Count>
              <Pagination.Next
                disabled={!canAdvance}
                onClick={() => onPageChange(page + 1)}
              />
            </Pagination.Root>
          )}
        </div>
      )}
    </>
  );
}
