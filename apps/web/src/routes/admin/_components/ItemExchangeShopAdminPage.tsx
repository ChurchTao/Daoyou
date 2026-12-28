import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Fieldset } from '@app/components/design-system/form';
import { Input, InputField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import type { ShopWeekly } from '@daoyou/contracts/admin/shop-analytics';
import type { ItemGrant } from '@daoyou/game-domain/inventory';
import {
  ITEM_EXCHANGE_SHOP_MAX_PRICE,
  type ItemExchangeShopItemMutation,
  type ItemExchangeShopItemView,
} from '@daoyou/game-domain/shops/exchange';
import {
  rewardDisplayItem,
  RewardItemSchema,
} from '@daoyou/game-rules/rewards/materials';
import { ItemExchangeShopItemMutationSchema } from '@daoyou/game-rules/shops/exchange';
import { useCallback, useEffect, useState } from 'react';
import { AdminItemCell } from './AdminItemCell';
import { AdminList } from './AdminList';
import { AdminPageHeader } from './AdminPage';
import { RewardItemPicker } from './RewardItemPicker';
import { ShopAnalytics } from './ShopAnalytics';

interface DraftState {
  id: string | null;
  item: ItemGrant | null;
  price: string;
  quantity: string;
  perUserLimit: string;
  status: 'active' | 'archived';
  sortOrder: string;
}

const emptyDraft: DraftState = {
  id: null,
  item: null,
  price: '1000',
  quantity: '1',
  perUserLimit: '',
  status: 'active',
  sortOrder: '0',
};

function parsePositiveInt(value: string, label: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label}必须为正整数`);
  }
  return parsed;
}

function toMutation(draft: DraftState): ItemExchangeShopItemMutation {
  if (!draft.item) throw new Error('请选择道具');
  return ItemExchangeShopItemMutationSchema.parse({
    item: { ...draft.item, quantity: parsePositiveInt(draft.quantity, '数量') },
    price: parsePositiveInt(draft.price, '价格'),
    perUserLimit: draft.perUserLimit.trim()
      ? parsePositiveInt(draft.perUserLimit, '每周限购')
      : null,
    status: draft.status,
    sortOrder: Number(draft.sortOrder),
  });
}

export interface ItemExchangeShopAdminPageProps {
  endpoint: string;
  title: string;
  priceLabel: string;
  currencyLabel: string;
  successText: string;
}

export function ItemExchangeShopAdminPage({
  endpoint,
  title,
  priceLabel,
  currencyLabel,
  successText,
}: ItemExchangeShopAdminPageProps) {
  const { add: addToast } = Toast.useToastManager();
  const [items, setItems] = useState<ItemExchangeShopItemView[]>([]);
  const [weekly, setWeekly] = useState<ShopWeekly>({});
  const [tab, setTab] = useState('manage');
  const [initialItem, setInitialItem] = useState<string>();
  const [draft, setDraft] = useState<DraftState>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState('');
  const [pendingArchive, setPendingArchive] =
    useState<ItemExchangeShopItemView | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await apiFetch(endpoint, { cache: 'no-store' });
      const data = (await response.json()) as {
        items?: ItemExchangeShopItemView[];
        weekly?: ShopWeekly;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? '加载商店失败');
      const nextItems = data.items ?? [];
      setItems(nextItems);
      setWeekly(data.weekly ?? {});
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [endpoint]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const reset = () => setDraft({ ...emptyDraft });
  const edit = (item: ItemExchangeShopItemView) => {
    setEditorError('');
    setEditorOpen(true);
    setDraft({
      id: item.id,
      item: item.item
        ? RewardItemSchema.parse({
            definitionId: item.item.definitionId,
            quantity: item.quantity,
            ...(item.item.instanceData
              ? { instanceData: item.item.instanceData }
              : {}),
          })
        : null,
      price: String(item.price),
      quantity: String(item.quantity),
      perUserLimit: item.perUserLimit ? String(item.perUserLimit) : '',
      status: item.status,
      sortOrder: String(item.sortOrder),
    });
  };

  const save = async () => {
    setEditorError('');
    setSaving(true);
    try {
      const response = await apiFetch(
        draft.id ? `${endpoint}/${draft.id}` : endpoint,
        {
          method: draft.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toMutation(draft)),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '保存失败');
      addToast({ title: successText, type: 'success' });
      reset();
      setEditorOpen(false);
      await load();
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const archive = async (item: ItemExchangeShopItemView) => {
    setSaving(true);
    try {
      const response = await apiFetch(`${endpoint}/${item.id}/archive`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '下架失败');
      addToast({ title: '商品已下架', type: 'success' });
      setPendingArchive(null);
      await load();
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '下架失败',
        type: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };
  const visibleItems = items.filter(
    (item) =>
      (filter === 'all' || item.status === filter) &&
      [
        item.item?.name,
        item.itemLibraryItemId,
        item.item?.definitionId,
        item.id,
      ].some((value) => value?.includes(query.trim())),
  );
  const preview =
    editorOpen && draft.item
      ? rewardDisplayItem({
          ...draft.item,
          quantity: Number(draft.quantity) || 1,
        })
      : undefined;
  const pageSize = 12;
  const pages = Math.max(1, Math.ceil(visibleItems.length / pageSize));
  const currentPage = Math.min(page, pages);
  function resetFilters() {
    setFilter('all');
    setQuery('');
    setPage(1);
  }
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={title}
        description="管理商品、兑换价格与每周限购。"
        actions={
          tab === 'manage' && (
            <Button
              variant="primary"
              onClick={() => {
                reset();
                setEditorError('');
                setEditorOpen(true);
              }}
            >
              新增商品
            </Button>
          )
        }
      />
      <Tabs.Root
        value={tab}
        onValueChange={(v) => {
          setInitialItem(undefined);
          setTab(String(v));
        }}
      >
        <TabStrip
          label="商店管理"
          options={[
            { value: 'manage', label: '商品管理' },
            { value: 'analytics', label: '销量分析' },
          ]}
        />
        <Tabs.Panel value="analytics" className="pt-4">
          <ShopAnalytics
            endpoint={endpoint}
            currency={currencyLabel}
            initialItem={initialItem}
          />
        </Tabs.Panel>
        <Tabs.Panel value="manage" className="space-y-4 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-72">
              <Input
                type="search"
                size="sm"
                aria-label="搜索商品"
                placeholder="搜索商品名称或 ID…"
                value={query}
                onValueChange={(v) => {
                  setQuery(v);
                  setPage(1);
                }}
              />
            </div>
            <SelectField
              size="sm"
              aria-label="商品状态"
              value={filter}
              onValueChange={(v) => {
                setFilter(v);
                setPage(1);
              }}
            >
              <SelectOption value="all">全部状态</SelectOption>
              <SelectOption value="active">上架中</SelectOption>
              <SelectOption value="archived">已下架</SelectOption>
            </SelectField>
            <Button variant="secondary" onClick={resetFilters}>
              重置
            </Button>
            <Button
              className="ml-auto"
              onClick={() => void load()}
              disabled={loading}
            >
              刷新
            </Button>
          </div>
          <AdminList
            label="商品"
            page={currentPage}
            pages={pages}
            total={visibleItems.length}
            onPageChange={setPage}
            loading={loading}
            error={loadError}
            retry={load}
            reset={query || filter !== 'all' ? resetFilters : undefined}
            headings={
              <>
                <th>商品</th>
                <th className="w-[20%]">兑换价格 / 数量</th>
                <th className="w-28">每周限购</th>
                <th className="w-[22%]">本周兑换</th>
                <th className="w-36">操作</th>
              </>
            }
          >
            {visibleItems
              .slice((currentPage - 1) * pageSize, currentPage * pageSize)
              .map((item) => {
                const sales = weekly[item.id];
                return (
                  <tr
                    key={item.id}
                    className="wrap-anywhere max-md:grid-cols-2"
                  >
                    <td className="max-md:col-span-full">
                      <AdminItemCell
                        item={item.item ?? undefined}
                        name={item.item?.name ?? '待重新配置的旧商品'}
                        quantityLabel="奖励"
                      >
                        <StatusLabel
                          tone={item.status === 'active' ? 'good' : 'neutral'}
                        >
                          {item.status === 'active' ? '上架中' : '已下架'}
                        </StatusLabel>
                      </AdminItemCell>
                    </td>
                    <td>
                      <span className="font-mono">{item.price}</span>{' '}
                      {currencyLabel}
                      <p className="text-ink-secondary text-xs">
                        每次 <span className="font-mono">{item.quantity}</span>{' '}
                        件
                      </p>
                    </td>
                    <td>
                      <span className="md:hidden">每周限购 </span>
                      <span className="font-mono">
                        {item.perUserLimit ?? '不限'}
                      </span>
                      <p className="text-ink-secondary text-xs">
                        排序 <span className="font-mono">{item.sortOrder}</span>
                      </p>
                    </td>
                    <td className="max-md:col-span-full">
                      <span className="md:hidden">本周兑换 </span>
                      {sales ? (
                        <>
                          <span className="font-mono">{sales.purchases}</span>{' '}
                          份 · <span className="font-mono">{sales.buyers}</span>{' '}
                          人
                          <p className="text-ink-secondary text-xs">
                            消耗{' '}
                            <span className="font-mono">{sales.spent}</span>{' '}
                            {currencyLabel}
                          </p>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-md:col-span-full">
                      <div className="flex flex-wrap gap-2">
                        {weekly[item.id] && (
                          <Button
                            onClick={() => {
                              setInitialItem(item.id);
                              setTab('analytics');
                            }}
                          >
                            查看分析
                          </Button>
                        )}
                        <Button disabled={saving} onClick={() => edit(item)}>
                          {item.item ? '编辑' : '重新配置'}
                        </Button>
                        {item.status === 'active' && (
                          <Button
                            disabled={saving}
                            variant="secondary"
                            onClick={() => setPendingArchive(item)}
                          >
                            下架
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </AdminList>
        </Tabs.Panel>
      </Tabs.Root>

      <AlertDialog.Root
        open={!!pendingArchive}
        busy={saving}
        onOpenChange={(open) => {
          if (!open) setPendingArchive(null);
        }}
      >
        <AlertDialog.Surface
          title="确认下架商品？"
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                取消
              </AlertDialog.Close>
              <Button
                variant="primary"
                loading={saving}
                onClick={() => pendingArchive && void archive(pendingArchive)}
              >
                确认下架
              </Button>
            </DialogActions>
          }
        >
          <p className="wrap-anywhere">
            下架后，玩家将无法再用{currencyLabel}兑换「
            {pendingArchive?.item?.name ??
              pendingArchive?.itemLibraryItemId ??
              pendingArchive?.id}
            」。
          </p>
        </AlertDialog.Surface>
      </AlertDialog.Root>
      <Drawer.Root open={editorOpen} onOpenChange={setEditorOpen} busy={saving}>
        <Drawer.Surface
          size="lg"
          title={draft.id ? '编辑商品' : '新增商品'}
          footer={
            <>
              {editorError && (
                <p role="alert" className="text-crimson text-sm">
                  {editorError}
                </p>
              )}
              <DialogActions>
                <Drawer.Close render={<Button variant="secondary" />}>
                  取消
                </Drawer.Close>
                <Button
                  variant="primary"
                  loading={saving}
                  onClick={() =>
                    draft.status === 'archived' &&
                    items.some(
                      (i) => i.id === draft.id && i.status === 'active',
                    )
                      ? setConfirmSave(true)
                      : void save()
                  }
                  disabled={!draft.item}
                >
                  {draft.id ? '保存修改' : '保存商品'}
                </Button>
              </DialogActions>
            </>
          }
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              {preview && (
                <AdminItemCell
                  item={preview}
                  name={preview.name}
                  quantityLabel="奖励"
                />
              )}
              <RewardItemPicker
                label={draft.item ? '更换道具' : '选择道具'}
                disabled={saving}
                onSelect={(item) =>
                  setDraft((current) => ({ ...current, item, quantity: '1' }))
                }
              />
            </div>
            {draft.item && (
              <Fieldset.Root
                disabled={saving}
                className="grid gap-4 sm:grid-cols-2"
              >
                <InputField
                  label={priceLabel}
                  value={draft.price}
                  onValueChange={(price) =>
                    setDraft((current) => ({ ...current, price }))
                  }
                  hint={`最高 ${ITEM_EXCHANGE_SHOP_MAX_PRICE}`}
                />
                <InputField
                  label="单次获得"
                  value={draft.quantity}
                  onValueChange={(quantity) =>
                    setDraft((current) => ({ ...current, quantity }))
                  }
                  disabled={draft.item?.definitionId === 'equipment.v6'}
                  hint="道装固定 1 件，其他道具最高 30 件"
                />
                <InputField
                  label="每周限购"
                  value={draft.perUserLimit}
                  onValueChange={(perUserLimit) =>
                    setDraft((current) => ({ ...current, perUserLimit }))
                  }
                  placeholder="留空表示不限"
                />
                <InputField
                  label="排序"
                  value={draft.sortOrder}
                  onValueChange={(sortOrder) =>
                    setDraft((current) => ({ ...current, sortOrder }))
                  }
                />
                <SelectField
                  label="状态"
                  value={draft.status}
                  onValueChange={(status) =>
                    setDraft((current) => ({
                      ...current,
                      status: status as DraftState['status'],
                    }))
                  }
                >
                  <SelectOption value="active">上架</SelectOption>
                  <SelectOption value="archived">下架</SelectOption>
                </SelectField>
              </Fieldset.Root>
            )}
          </div>
          <AlertDialog.Root
            open={confirmSave}
            onOpenChange={setConfirmSave}
            busy={saving}
          >
            <AlertDialog.Surface
              title="保存并下架商品？"
              footer={
                <DialogActions>
                  <AlertDialog.Close render={<Button variant="secondary" />}>
                    取消
                  </AlertDialog.Close>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setConfirmSave(false);
                      void save();
                    }}
                  >
                    保存并下架
                  </Button>
                </DialogActions>
              }
            >
              保存修改后，玩家将无法再用{currencyLabel}兑换该商品。
            </AlertDialog.Surface>
          </AlertDialog.Root>
        </Drawer.Surface>
      </Drawer.Root>
    </div>
  );
}
