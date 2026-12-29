import { Badge, StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { AdminList } from '../_components/AdminList';

import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import {
  categoryLabels,
  difficultyLabels,
} from '@app/components/feature/baixiao/questionLabels';

import { requestBaixiao } from '@app/lib/api/baixiao';
import {
  BAIXIAO_ADMIN_PAGE_SIZE,
  type BaixiaoAdminQuestionPage,
  type BaixiaoQuestionStatus,
} from '@daoyou/contracts/baixiao/meet';
import { useEffect, useState } from 'react';
import {
  categories,
  difficulties,
  statusLabels,
  type BankQuestion,
} from './presentation';

const initialFilters = { query: '', category: '', difficulty: '', status: '' };

function QuestionDetails({ item }: { item: BankQuestion }) {
  return (
    <div className="space-y-4 text-sm wrap-anywhere">
      <p className="text-base font-semibold">{item.prompt}</p>
      <p>
        {categoryLabels[item.category]} · {difficultyLabels[item.difficulty]} ·{' '}
        {item.kind === 'choice' ? '单选' : '是非'} · {statusLabels[item.status]}
      </p>
      <ol className="list-decimal space-y-1 pl-5">
        {item.options.map((option, index) => (
          <li
            key={option}
            className={
              index === item.correct ? 'text-teal font-semibold' : undefined
            }
          >
            {option}
            {index === item.correct && '（正确）'}
          </li>
        ))}
      </ol>
      <dl className="text-ink-secondary grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
        <dt>解析</dt>
        <dd>{item.explanation}</dd>
        <dt>出处</dt>
        <dd>{item.source}</dd>
        <dt>知识点</dt>
        <dd className="font-mono">{item.knowledgeKey}</dd>
      </dl>
    </div>
  );
}

export function BaixiaoBankList({
  revision,
  pending,
  changeStatus,
}: {
  revision: number;
  pending: boolean;
  changeStatus: (
    ids: string[],
    status: BaixiaoQuestionStatus,
  ) => Promise<boolean>;
}) {
  const [detail, setDetail] = useState<BankQuestion | null>(null);
  const [action, setAction] = useState<BaixiaoQuestionStatus | null>(null);
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState(initialFilters);
  const [checked, setChecked] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [response, setResponse] = useState<{
    key: string;
    data?: BaixiaoAdminQuestionPage;
    error?: string;
  }>();
  const params = new URLSearchParams({ page: String(page + 1) });
  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) params.set(key, value.trim());
  }
  const query = params.toString();
  const requestKey = `${revision}:${retry}:${query}`;

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(
      () => {
        void requestBaixiao<BaixiaoAdminQuestionPage>(
          `/api/admin/baixiao-meet/questions?${query}`,
          { signal: request.signal },
        )
          .then((data) => {
            if (!request.signal.aborted) setResponse({ key: requestKey, data });
          })
          .catch((cause: unknown) => {
            if (!request.signal.aborted) {
              setResponse({
                key: requestKey,
                error:
                  cause instanceof Error ? cause.message : '题目列表读取失败。',
              });
            }
          });
      },
      query.includes('&query=') ? 200 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [query, requestKey]);

  const loaded = response?.key === requestKey ? response : undefined;
  const pageCount = Math.max(
    1,
    Math.ceil((loaded?.data?.total ?? 0) / BAIXIAO_ADMIN_PAGE_SIZE),
  );
  const current = (loaded?.data?.page ?? page + 1) - 1;
  const visible = loaded?.data?.bank ?? [];
  const selected = visible.filter(({ id }) => checked.includes(id));
  const allSelected = visible.length > 0 && selected.length === visible.length;
  const filtered = Object.values(filters).some(Boolean);

  function updateFilters(next: typeof filters) {
    setFilters(next);
    setChecked([]);
    setPage(0);
  }

  function movePage(next: number) {
    setPage(next);
    setChecked([]);
  }

  const ids = selected
    .filter((item) => item.status !== action)
    .map((item) => item.id);
  async function applyStatus() {
    if (!action || !ids.length || pending) return;
    if (await changeStatus(ids, action)) setChecked([]);
    setAction(null);
  }
  return (
    <section aria-labelledby="baixiao-bank-list" className="space-y-3">
      <h3 id="baixiao-bank-list" className="text-lg font-semibold">
        题目列表
      </h3>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(10rem,2fr)_minmax(7.5rem,1fr)_minmax(5rem,0.7fr)_minmax(5rem,0.7fr)]">
        <InputField
          label="搜索题干"
          type="search"
          maxLength={180}
          placeholder="输入题干关键词"
          containerClassName="col-span-2 min-w-0 sm:col-span-1"
          value={filters.query}
          onValueChange={(query) => updateFilters({ ...filters, query })}
        />
        <SelectField
          label="分类"
          value={filters.category}
          onValueChange={(category) => updateFilters({ ...filters, category })}
        >
          <SelectOption value="">全部分类</SelectOption>
          {categories.map((category) => (
            <SelectOption key={category} value={category}>
              {categoryLabels[category]}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          label="难度"
          value={filters.difficulty}
          onValueChange={(difficulty) =>
            updateFilters({ ...filters, difficulty })
          }
        >
          <SelectOption value="">全部难度</SelectOption>
          {difficulties.map((difficulty) => (
            <SelectOption key={difficulty} value={difficulty}>
              {difficultyLabels[difficulty]}
            </SelectOption>
          ))}
        </SelectField>
        <SelectField
          label="状态"
          value={filters.status}
          onValueChange={(status) => updateFilters({ ...filters, status })}
        >
          <SelectOption value="">全部状态</SelectOption>
          {Object.entries(statusLabels).map(([status, label]) => (
            <SelectOption key={status} value={status}>
              {label}
            </SelectOption>
          ))}
        </SelectField>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-x-3">
          {visible.length > 0 && (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
              <Checkbox
                checked={allSelected}
                disabled={pending}
                onCheckedChange={(checked) =>
                  setChecked(checked ? visible.map(({ id }) => id) : [])
                }
              />
              选中本页
            </label>
          )}
          {filtered && visible.length > 0 && (
            <Button
              variant="secondary"

              onClick={() => updateFilters(initialFilters)}
            >
              清除筛选
            </Button>
          )}
        </div>
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="text-ink-secondary">
              已选 <b className="font-mono">{selected.length}</b> 题
            </span>
            <Button
              disabled={
                pending || !selected.some(({ status }) => status === 'retired')
              }

              onClick={() => setAction('published')}
            >
              恢复所选
            </Button>
            <Button
              disabled={
                pending ||
                !selected.some(({ status }) => status === 'published')
              }

              onClick={() => setAction('retired')}
            >
              停用所选
            </Button>
          </div>
        )}
      </div>
      <AdminList
        label="题目"
        loading={!loaded}
        retry={() => setRetry((n) => n + 1)}
        error={loaded?.error}
        total={loaded?.data?.total ?? 0}
        page={current + 1}
        pages={pageCount}
        onPageChange={(next) => movePage(next - 1)}
        reset={filtered ? () => updateFilters(initialFilters) : undefined}
        headings={
          <>
            <th className="w-12">
              <span className="sr-only">选择</span>
            </th>
            <th>题干</th>
            <th className="w-36">分类 / 难度</th>
            <th className="w-20">状态</th>
            <th className="w-24 text-right">操作</th>
          </>
        }
      >
        {visible.map((item) => (
          <tr
            key={item.id}
            className="wrap-anywhere max-md:grid-cols-[auto_1fr_auto_auto]"
          >
            <td className="max-md:row-span-2">
              <Checkbox
                checked={checked.includes(item.id)}
                disabled={pending}
                aria-label={`选中 ${item.prompt}`}
                onCheckedChange={(selected) =>
                  setChecked(
                    selected
                      ? [...checked, item.id]
                      : checked.filter((id) => id !== item.id),
                  )
                }
              />
            </td>
            <td className="max-md:col-span-3">
              <p>{item.prompt}</p>
              <Badge>{item.kind === 'choice' ? '单选' : '是非'}</Badge>
            </td>
            <td>
              {categoryLabels[item.category]} ·{' '}
              {difficultyLabels[item.difficulty]}
            </td>
            <td>
              <StatusLabel
                tone={item.status === 'published' ? 'good' : 'neutral'}
              >
                {statusLabels[item.status]}
              </StatusLabel>
            </td>
            <td className="text-right">
              <Button onClick={() => setDetail(item)}>详情</Button>
            </td>
          </tr>
        ))}
      </AdminList>
      {detail && (
        <Drawer.Root
          open
          onOpenChange={(open) => {
            if (!open) setDetail(null);
          }}
        >
          <Drawer.Surface title="题目详情" size="md">
            <QuestionDetails item={detail} />
          </Drawer.Surface>
        </Drawer.Root>
      )}
      <AlertDialog.Root
        open={!!action}
        busy={pending}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
      >
        <AlertDialog.Surface
          title={action === 'retired' ? '停用所选题目？' : '恢复所选题目？'}
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                取消
              </AlertDialog.Close>
              <Button
                variant="primary"
                loading={pending}
                disabled={!ids.length}
                onClick={() => void applyStatus()}
              >
                确认{action && statusLabels[action]}
              </Button>
            </DialogActions>
          }
        >
          已选 {selected.length} 题，将{action && statusLabels[action]}其中{' '}
          {ids.length} 题。状态已符合的题目保持不变。
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </section>
  );
}
