import { Pagination } from '@app/components/design-system/pagination';

import { BEAST_PICKER_PAGE_SIZE } from '@daoyou/contracts/beasts';

export function BeastPickerPager({
  page,
  total,
  loading,
  onPage,
}: {
  page: number;
  total: number;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  if (total <= BEAST_PICKER_PAGE_SIZE) return null;
  const pages = Math.max(1, Math.ceil(total / BEAST_PICKER_PAGE_SIZE));
  return (
    <Pagination.Root className="flex-nowrap pt-2">
      <Pagination.Previous
        disabled={loading || page <= 1}
        onClick={() => onPage(page - 1)}
      />
      <Pagination.Count>
        {page} / {pages}
      </Pagination.Count>
      <Pagination.Next
        disabled={loading || page >= pages}
        onClick={() => onPage(page + 1)}
      />
    </Pagination.Root>
  );
}
