import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Input } from '@app/components/design-system/input';
import { Pagination } from '@app/components/design-system/pagination';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';

import { apiFetch } from '@app/lib/api/fetch';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import { usePlayerSession } from '@app/lib/resources/player';
import type { VaultView } from '@daoyou/contracts/forging';
import { MATERIAL_TYPE_NAMES } from '@daoyou/game-domain/inventory';
import { useEffect, useRef, useState } from 'react';
import { combatV6Request, mutationBody } from '../combat-v6/request';

export function VaultWithdrawal({
  onChanged,
}: { onChanged?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>从洞府宝库取出</Button>
      <Drawer.Root
        busy={withdrawing}
        open={open}
        onOpenChange={(open) => {
          if (!open) setOpen(false);
        }}
      >
        <Drawer.Surface
          layout="workspace"
          title="洞府宝库 · 取出物品"
          size="sm"
        >
          {open ? (
            <VaultWithdrawalList
              onChanged={onChanged}
              onPending={setWithdrawing}
            />
          ) : null}
        </Drawer.Surface>
      </Drawer.Root>
    </>
  );
}

/** Historical facts stay in a text list; only withdrawn items enter the shared grid. */
interface VaultListProps {
  onChanged?: () => void;
  onPending?: (pending: boolean) => void;
}
export function VaultWithdrawalList({
  onChanged,
  onPending,
}: VaultListProps = {}) {
  const owner = usePlayerSession().data?.activeCultivator?.id;
  return <VaultList key={owner} onChanged={onChanged} onPending={onPending} />;
}

function VaultList({ onChanged, onPending }: VaultListProps) {
  const [view, setView] = useState<VaultView>();
  const [kind, setKind] = useState<'material' | 'consumable'>('material');
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const alive = useRef(true);
  const { add: addToast } = Toast.useToastManager();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void combatV6Request<VaultView>(
      `/api/combat-v6/forging/vault?${new URLSearchParams({ page: String(page), search, kind })}`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setView(data);
          setPage(data.page);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [page, search, kind, refresh]);
  async function withdraw(items: VaultView['items']) {
    if (busy.current || items.length === 0) return;
    busy.current = true;
    setPending(true);
    onPending?.(true);
    try {
      const result = await consumeResourceMutation<{ stored: boolean }>(
        await apiFetch(
          items.length === 1
            ? '/api/combat-v6/forging/vault/withdraw'
            : '/api/combat-v6/forging/vault/withdraw-page',
          mutationBody(
            items.length === 1
              ? {
                  id: items[0].id,
                  kind: items[0].kind,
                  expectedQuantity: items[0].quantity,
                }
              : {
                  items: items.map((item) => ({
                    id: item.id,
                    kind: item.kind,
                    expectedQuantity: item.quantity,
                  })),
                },
          ),
        ),
      );
      if (!alive.current) return;
      addToast({
        title:
          items.length === 1
            ? `已取出 ${items[0].name} ×${items[0].quantity}${result.stored ? '，背包放不下的部分已存入储藏室' : ''}`
            : `已取出本页 ${items.length} 种物品${result.stored ? '，背包放不下的部分已存入储藏室' : ''}`,
        type: 'success',
      });
      onChanged?.();
    } catch (e) {
      if (alive.current)
        addToast({
          title: e instanceof Error ? e.message : '取出失败，请重新核对',
          type: 'danger',
        });
    } finally {
      busy.current = false;
      onPending?.(false);
      if (alive.current) {
        setPending(false);
        setView(undefined);
        setRefresh((n) => n + 1);
      }
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <SelectField
          aria-label="宝库物品类型"
          value={kind}
          disabled={pending}
          onValueChange={(nextValue) => {
            setKind(nextValue as typeof kind);
            setPage(0);
            setView(undefined);
          }}
        >
          <SelectOption value="material">材料与灵种</SelectOption>
          <SelectOption value="consumable">丹药与消耗品</SelectOption>
        </SelectField>
        <div className="min-w-0 flex-1">
          <Input
            aria-label="搜索宝库物品"
            placeholder="搜索宝库物品"
            value={search}
            disabled={pending}
            onValueChange={(nextValue) => {
              setSearch(nextValue);
              setPage(0);
              setView(undefined);
            }}
          />
        </div>
      </div>
      {error ? (
        <ContentState
          kind="error"
          action={
            <Button
              disabled={pending}
              onClick={() => {
                setView(undefined);
                setRefresh((n) => n + 1);
              }}
            >
              重新读取
            </Button>
          }
        >
          {error}
        </ContentState>
      ) : null}
      {!view && !error ? <p role="status">正在读取宝库……</p> : null}
      {view?.total === 0 ? (
        <ContentState kind="empty">暂无物品。</ContentState>
      ) : null}
      {view && view.items.some((item) => !item.unavailableReason) ? (
        <Button
          disabled={pending}
          loading={pending}
          onClick={() =>
            void withdraw(view.items.filter((item) => !item.unavailableReason))
          }
        >
          取出本页
        </Button>
      ) : null}
      <div className="divide-ink/10 divide-y">
        {view?.items.map((item) => (
          <div key={item.id} className="space-y-2 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words">
                  {item.name}{' '}
                  <span className="font-mono">×{item.quantity}</span>
                </p>
                <p className="text-ink-secondary">
                  {item.rank} ·{' '}
                  {item.type === 'seed'
                    ? '灵种'
                    : (MATERIAL_TYPE_NAMES[
                        item.type as keyof typeof MATERIAL_TYPE_NAMES
                      ] ?? item.type)}
                </p>
              </div>
              <Button
                disabled={pending || !!item.unavailableReason}
                onClick={() => void withdraw([item])}
              >
                全部取出
              </Button>
            </div>
            {item.description ? (
              <p className="text-ink-secondary break-words whitespace-pre-line">
                {item.description}
              </p>
            ) : null}
            {item.unavailableReason ? (
              <p className="text-ink-secondary">{item.unavailableReason}</p>
            ) : null}
            {item.type === 'seed' && item.unavailableReason ? (
              <ButtonLink href="/game/seed-migration" variant="secondary">
                旧灵种转化
              </ButtonLink>
            ) : null}
          </div>
        ))}
      </div>
      {view && view.total > 40 ? (
        <Pagination.Root>
          <Pagination.Previous
            disabled={pending || view.page === 0}
            onClick={() => {
              setPage(view.page - 1);
              setView(undefined);
            }}
          />
          <Pagination.Count>
            {view.page + 1} / {Math.ceil(view.total / 40)}
          </Pagination.Count>
          <Pagination.Next
            disabled={pending || (view.page + 1) * 40 >= view.total}
            onClick={() => {
              setPage(view.page + 1);
              setView(undefined);
            }}
          />
        </Pagination.Root>
      ) : null}
    </div>
  );
}
