import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { Fieldset } from '@app/components/design-system/form';
import { InputField, TextareaField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import { ELEMENT_VALUES } from '@daoyou/constants/elements';
import { QUALITY_VALUES, type Quality } from '@daoyou/constants/qualities';
import {
  DEFAULT_ITEM_LIBRARY_DAILY_MATERIAL_GENERATION_SETTINGS,
  type ItemLibraryDailyMaterialGenerationSettings,
} from '@daoyou/contracts/application-settings';
import type { CreateItemLibraryEntry } from '@daoyou/contracts/items/library';
import {
  INVENTORY_MATERIAL_TYPES,
  MATERIAL_TYPE_NAMES,
  MATERIAL_TYPE_VALUES,
} from '@daoyou/game-domain/inventory';
import type { ItemLibraryEntry } from '@daoyou/game-domain/items/catalog';
import {
  libraryMaterialGrant,
  rewardDisplayItem,
} from '@daoyou/game-rules/rewards/materials';
import { getSpiritGardenSeedCandidates } from '@daoyou/game-rules/spirit-field';
import { useCallback, useEffect, useState } from 'react';
import { AdminDialog } from '../_components/AdminDialog';
import { AdminItemCell } from '../_components/AdminItemCell';
import { AdminList } from '../_components/AdminList';
import { AdminPageHeader } from '../_components/AdminPage';
import {
  buildItemLibrarySubmitBody,
  createEmptyDraft,
  entryToDraft,
  type ItemLibraryDraft,
} from './itemLibraryEditor.helpers';
interface ItemLibraryResponse {
  items?: ItemLibraryEntry[];
  item?: ItemLibraryEntry;
  total?: number;
  totalPages?: number;
  generated?: number;
  error?: string;
}
interface DailyMaterialGenerationSettingsResponse {
  settings?: ItemLibraryDailyMaterialGenerationSettings;
  error?: string;
}
export default function ItemLibraryAdminPage() {
  const { add: addToast } = Toast.useToastManager();
  const [items, setItems] = useState<ItemLibraryEntry[]>([]);
  const [draft, setDraft] = useState<ItemLibraryDraft>(() =>
    createEmptyDraft(),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [panel, setPanel] = useState<'edit' | 'generate' | 'daily' | null>(
    null,
  );
  const [generationKind, setGenerationKind] = useState('material');
  const [materialFilter, setMaterialFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('published');
  const [total, setTotal] = useState(0);
  const [quality, setQuality] = useState('');
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [confirmation, setConfirmation] = useState<'archive' | 'save' | null>(
    null,
  );
  const [dailyLoadFailed, setDailyLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [generateCount, setGenerateCount] = useState('20');
  const [generateType, setGenerateType] =
    useState<(typeof MATERIAL_TYPE_VALUES)[number]>('herb');
  const [generateQuality, setGenerateQuality] = useState(QUALITY_VALUES[0]);
  const [generateSeed, setGenerateSeed] = useState('');
  const [seedGenerateCount, setSeedGenerateCount] = useState('10');
  const [seedGenerateQuality, setSeedGenerateQuality] = useState<Quality>(
    QUALITY_VALUES[0],
  );
  const [seedGenerateElement, setSeedGenerateElement] = useState('');
  const seedGenerateCandidates =
    getSpiritGardenSeedCandidates(seedGenerateQuality);
  const [dailySettings, setDailySettings] =
    useState<ItemLibraryDailyMaterialGenerationSettings>(
      DEFAULT_ITEM_LIBRARY_DAILY_MATERIAL_GENERATION_SETTINGS,
    );
  const [dailySettingsLoading, setDailySettingsLoading] = useState(true);
  const [dailySettingsSaving, setDailySettingsSaving] = useState(false);

  const openPanel = (next: typeof panel) => {
    setDialogError('');
    setConfirmation(null);
    if (next === 'daily') {
      setDailySettingsLoading(true);
      setDailyLoadFailed(false);
    }
    setPanel(next);
  };

  const loadItems = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      params.set('type', 'material');
      if (query.trim()) params.set('q', query.trim());
      params.set('page', String(page));
      params.set('pageSize', '24');
      if (quality) params.set('quality', quality);
      if (materialFilter) params.set('materialType', materialFilter);

      const response = await apiFetch(
        `/api/admin/item-library?${params.toString()}`,
        { signal },
      );
      const data = (await response.json()) as ItemLibraryResponse;
      if (!response.ok) {
        throw new Error(data.error ?? '加载道具库失败');
      }
      if (signal?.aborted) return;
      setTotal(data.total ?? 0);
      if (page > (data.totalPages ?? 1)) {
        setPage(data.totalPages ?? 1);
        return;
      }
      setItems(data.items ?? []);
      setTotalPages(data.totalPages ?? 1);
    },
    [page, query, statusFilter, materialFilter, quality],
  );
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setLoadError('');
      try {
        await loadItems(controller.signal);
      } catch (error) {
        if (!controller.signal.aborted)
          setLoadError(
            error instanceof Error ? error.message : '加载材料库失败',
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadItems, revision]);
  useEffect(() => {
    if (panel !== 'daily') return;
    let cancelled = false;

    (async () => {
      setDailySettingsLoading(true);
      try {
        const response = await apiFetch(
          '/api/admin/item-library/materials/daily-generation-settings',
        );
        const data =
          (await response.json()) as DailyMaterialGenerationSettingsResponse;
        if (!response.ok || !data.settings) {
          throw new Error(data.error ?? '加载每日生成配置失败');
        }
        if (!cancelled) setDailySettings(data.settings);
      } catch (error) {
        if (!cancelled) {
          setDailyLoadFailed(true);
          setDialogError(
            error instanceof Error ? error.message : '加载每日生成配置失败',
          );
        }
      } finally {
        if (!cancelled) setDailySettingsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [addToast, panel]);

  const setDraftField = <K extends keyof ItemLibraryDraft>(
    key: K,
    value: ItemLibraryDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const buildSubmitBody = async () => {
    return buildItemLibrarySubmitBody(draft);
  };

  const save = async () => {
    if (!draft.rowId && !draft.itemId.trim()) {
      setDialogError('请填写材料 ID');
      return;
    }

    setDialogError('');
    setSaving(true);
    try {
      const body = await buildSubmitBody();
      const isUpdate = Boolean(draft.rowId);
      const bodyToSend = isUpdate
        ? (() => {
            const copy = { ...body };
            delete (copy as Partial<CreateItemLibraryEntry>).itemId;
            return copy;
          })()
        : body;
      const response = await apiFetch(
        isUpdate
          ? `/api/admin/item-library/${draft.rowId}`
          : '/api/admin/item-library',
        {
          method: isUpdate ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyToSend),
        },
      );
      const data = (await response.json()) as ItemLibraryResponse;
      if (!response.ok || !data.item) {
        throw new Error(data.error ?? '保存道具失败');
      }

      setDraft(entryToDraft(data.item));
      refresh();
      openPanel(null);
      addToast({ title: '材料已保存', type: 'success' });
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : '保存道具失败');
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    if (!draft.rowId) return;
    setDialogError('');
    setSaving(true);
    try {
      const response = await apiFetch(
        `/api/admin/item-library/${draft.rowId}/archive`,
        { method: 'POST' },
      );
      const data = (await response.json()) as ItemLibraryResponse;
      if (!response.ok || !data.item) {
        throw new Error(data.error ?? '归档道具失败');
      }
      setDraft(entryToDraft(data.item));
      refresh();
      openPanel(null);
      addToast({ title: '材料已归档', type: 'success' });
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : '归档道具失败');
    } finally {
      setSaving(false);
    }
  };

  const generateMaterials = async () => {
    const count = Number(generateCount);
    if (!Number.isInteger(count) || count < 1) {
      setDialogError('生成数量必须为正整数');
      return;
    }
    setDialogError('');
    setSaving(true);
    try {
      const response = await apiFetch(
        '/api/admin/item-library/materials/generate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            count,
            materialType: generateType,
            quality: generateQuality,
            status: 'published',
            seed: generateSeed.trim() || undefined,
          }),
        },
      );
      const data = (await response.json()) as ItemLibraryResponse;
      if (!response.ok) {
        throw new Error(data.error ?? '批量生成材料失败');
      }
      const generated = data.generated ?? data.items?.length ?? 0;
      addToast({
        title: generated > 0 ? `已生成 ${generated} 个材料` : '本次未生成材料',
        type: generated > 0 ? 'success' : 'default',
      });
      refresh();
      openPanel(null);
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : '批量生成材料失败',
      );
    } finally {
      setSaving(false);
    }
  };

  const generateSpiritSeeds = async () => {
    const count = Number(seedGenerateCount);
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      setDialogError('灵种生成数量必须为 1 至 50 的整数');
      return;
    }
    setDialogError('');
    setSaving(true);
    try {
      const response = await apiFetch(
        '/api/admin/item-library/seeds/generate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            count,
            quality: seedGenerateQuality,
            element: seedGenerateElement || undefined,
            status: 'published',
          }),
        },
      );
      const data = (await response.json()) as ItemLibraryResponse;
      if (!response.ok) {
        throw new Error(data.error ?? '批量生成灵种失败');
      }
      const generated = data.generated ?? data.items?.length ?? 0;
      addToast({
        title:
          generated > 0
            ? `已生成 ${generated} 枚灵种并写入道具库`
            : '本次未生成灵种',
        type: generated > 0 ? 'success' : 'default',
      });
      setQuery('');
      setPage(1);
      refresh();
      openPanel(null);
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : '批量生成灵种失败',
      );
    } finally {
      setSaving(false);
    }
  };

  const saveDailySettings = async () => {
    if (!Number.isInteger(dailySettings.count) || dailySettings.count < 1) {
      setDialogError('每日生成数量必须为正整数');
      return;
    }

    setDialogError('');
    setDailySettingsSaving(true);
    try {
      const response = await apiFetch(
        '/api/admin/item-library/materials/daily-generation-settings',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(dailySettings),
        },
      );
      const data =
        (await response.json()) as DailyMaterialGenerationSettingsResponse;
      if (!response.ok || !data.settings) {
        throw new Error(data.error ?? '保存每日生成配置失败');
      }
      setDailySettings(data.settings);
      openPanel(null);
      addToast({ title: '每日生成配置已保存', type: 'success' });
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : '保存每日生成配置失败',
      );
    } finally {
      setDailySettingsSaving(false);
    }
  };

  function refresh() {
    setLoading(true);
    setRevision((v) => v + 1);
  }
  function resetFilters() {
    setQuery('');
    setQuality('');
    setMaterialFilter('');
    setStatusFilter('published');
    setPage(1);
    refresh();
  }
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="材料库"
        description="维护可用于上架和发放的材料与灵种。"
        actions={
          <>
            <Button
              variant="primary"
              onClick={() => {
                setDraft(createEmptyDraft());
                openPanel('edit');
              }}
            >
              新增材料
            </Button>
            <Button variant="secondary" onClick={() => openPanel('daily')}>
              每日生成设置
            </Button>
            <Button onClick={() => openPanel('generate')}>批量生成</Button>
          </>
        }
      />
      <OptionStrip
        label="发布状态"
        value={statusFilter}
        options={[
          { value: 'published', label: '已发布' },
          { value: 'archived', label: '已归档' },
        ]}
        onValueChange={(v) => {
          setStatusFilter(v);
          setPage(1);
          refresh();
        }}
      />
      <div className="flex flex-wrap items-end gap-4">
        <InputField
          label="搜索材料"
          placeholder="名称或 ID"
          type="search"
          value={query}
          onValueChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
        />
        <SelectField
          label="材料分类"
          value={materialFilter}
          onValueChange={(v) => {
            setMaterialFilter(v);
            setPage(1);
          }}
        >
          <SelectOption value="">全部</SelectOption>
          {INVENTORY_MATERIAL_TYPES.map((v) => (
            <SelectOption key={v} value={v}>
              {MATERIAL_TYPE_NAMES[v]}
            </SelectOption>
          ))}
          <SelectOption value="seed">灵种</SelectOption>
        </SelectField>

        <SelectField
          label="品阶"
          value={quality}
          onValueChange={(v) => {
            setQuality(v);
            setPage(1);
          }}
        >
          <SelectOption value="">全部品阶</SelectOption>
          {QUALITY_VALUES.map((v) => (
            <SelectOption key={v} value={v}>
              {v}
            </SelectOption>
          ))}
        </SelectField>
        <Button variant="secondary" onClick={resetFilters}>
          重置
        </Button>
        <Button className="ml-auto" onClick={refresh} disabled={loading}>
          刷新
        </Button>
      </div>
      <AdminList
        label="材料"
        page={page}
        total={total}
        pages={totalPages}
        onPageChange={(p) => {
          setPage(p);
          refresh();
        }}
        loading={loading}
        error={loadError}
        retry={refresh}
        reset={
          query || quality || materialFilter || statusFilter !== 'published'
            ? resetFilters
            : undefined
        }
        headings={
          <>
            <th>材料 / ID</th>
            <th className="w-28">分类</th>
            <th className="w-24">品阶</th>
            <th className="w-24">五行</th>
            <th className="w-24">操作</th>
          </>
        }
      >
        {items.map((entry) => {
          if (entry.type !== 'material') return null;
          let item;
          try {
            item = rewardDisplayItem(libraryMaterialGrant(entry));
          } catch {
            /* 旧材料只读展示。 */
          }
          return (
            <tr
              key={entry.id}
              className="max-md:grid-cols-[auto_auto_minmax(0,1fr)_auto]"
            >
              <td className="max-md:col-span-full">
                <AdminItemCell
                  item={item}
                  name={entry.name}
                  quantityLabel="库存"
                >
                  <p className="text-ink-secondary font-mono text-xs">
                    {entry.itemId}
                  </p>
                  {!item && (
                    <p className="text-crimson text-xs">
                      旧材料，不能用于新版发放
                    </p>
                  )}
                </AdminItemCell>
              </td>
              <td>
                {entry.payload.type === 'seed'
                  ? '灵种'
                  : MATERIAL_TYPE_NAMES[entry.payload.type]}
              </td>
              <td>{entry.payload.rank}</td>
              <td>{entry.payload.element ?? '—'}</td>
              <td>
                {item ? (
                  <Button
                    onClick={() => {
                      setDraft(entryToDraft(entry));
                      openPanel('edit');
                    }}
                  >
                    编辑
                  </Button>
                ) : (
                  '已弃用'
                )}
              </td>
            </tr>
          );
        })}
      </AdminList>
      <Drawer.Root
        open={panel === 'edit'}
        busy={saving}
        onOpenChange={(open) => {
          if (!open) openPanel(null);
        }}
      >
        <Drawer.Surface
          size="lg"
          title={draft.rowId ? '编辑材料' : '新增材料'}
          footer={
            <>
              {dialogError && (
                <p role="alert" className="text-crimson text-sm">
                  {dialogError}
                </p>
              )}
              <DialogActions>
                {draft.rowId && draft.status !== 'archived' && (
                  <Button
                    disabled={saving}
                    className="mr-auto"
                    onClick={() => setConfirmation('archive')}
                  >
                    归档材料
                  </Button>
                )}
                <Drawer.Close render={<Button variant="secondary" />}>
                  取消
                </Drawer.Close>
                <Button
                  variant="primary"
                  loading={saving}
                  onClick={() =>
                    draft.status === 'archived' &&
                    items.some(
                      (i) => i.id === draft.rowId && i.status === 'published',
                    )
                      ? setConfirmation('save')
                      : void save()
                  }
                >
                  保存材料
                </Button>
              </DialogActions>
            </>
          }
        >
          <Fieldset.Root
            disabled={saving}
            className="grid min-w-0 gap-4 sm:grid-cols-2"
          >
            <Fieldset.Legend className="sr-only">材料属性</Fieldset.Legend>
            <InputField
              label="材料 ID"
              value={draft.itemId}
              disabled={Boolean(draft.rowId)}
              onValueChange={(v) => setDraftField('itemId', v)}
            />
            <InputField
              label="名称"
              value={draft.name}
              disabled={draft.materialType === 'seed'}
              onValueChange={(v) => setDraftField('name', v)}
            />
            <SelectField
              label="种类"
              value={draft.materialType}
              disabled={draft.materialType === 'seed'}
              onValueChange={(v) =>
                setDraftField(
                  'materialType',
                  v as ItemLibraryDraft['materialType'],
                )
              }
            >
              {INVENTORY_MATERIAL_TYPES.map((v) => (
                <SelectOption key={v} value={v}>
                  {MATERIAL_TYPE_NAMES[v]}
                </SelectOption>
              ))}
              {draft.materialType === 'seed' && (
                <SelectOption value="seed">灵种</SelectOption>
              )}
            </SelectField>
            <SelectField
              label="品阶"
              value={draft.materialRank}
              disabled={draft.materialType === 'seed'}
              onValueChange={(v) =>
                setDraftField(
                  'materialRank',
                  v as ItemLibraryDraft['materialRank'],
                )
              }
            >
              {QUALITY_VALUES.map((v) => (
                <SelectOption key={v}>{v}</SelectOption>
              ))}
            </SelectField>
            <SelectField
              label="五行"
              value={draft.materialElement}
              disabled={draft.materialType === 'seed'}
              onValueChange={(v) =>
                setDraftField(
                  'materialElement',
                  v as ItemLibraryDraft['materialElement'],
                )
              }
            >
              <SelectOption value="">无</SelectOption>
              {ELEMENT_VALUES.map((v) => (
                <SelectOption key={v}>{v}</SelectOption>
              ))}
            </SelectField>
            <SelectField
              label="发布状态"
              value={draft.status}
              onValueChange={(v) =>
                setDraftField('status', v as ItemLibraryDraft['status'])
              }
            >
              <SelectOption value="published">已发布</SelectOption>
              <SelectOption value="archived">已归档</SelectOption>
            </SelectField>
            <div className="sm:col-span-2">
              <TextareaField
                label="描述"
                rows={4}
                value={draft.description}
                disabled={draft.materialType === 'seed'}
                onChange={(event) =>
                  setDraftField('description', event.currentTarget.value)
                }
              />
            </div>
          </Fieldset.Root>
          <AlertDialog.Root
            open={!!confirmation}
            busy={saving}
            onOpenChange={(open) => {
              if (!open) setConfirmation(null);
            }}
          >
            <AlertDialog.Surface
              title="确认归档材料？"
              footer={
                <DialogActions>
                  <AlertDialog.Close render={<Button variant="secondary" />}>
                    取消
                  </AlertDialog.Close>
                  <Button
                    variant="primary"
                    loading={saving}
                    onClick={() => {
                      setConfirmation(null);
                      if (confirmation === 'save') void save();
                      else void archive();
                    }}
                  >
                    确认归档
                  </Button>
                </DialogActions>
              }
            >
              <p className="wrap-anywhere">
                归档后，「{draft.itemId}」将移出已发布列表。
                {confirmation === 'archive'
                  ? '本次编辑的其他修改不会保存。'
                  : '本次编辑将一并保存。'}
              </p>
            </AlertDialog.Surface>
          </AlertDialog.Root>
        </Drawer.Surface>
      </Drawer.Root>
      <AdminDialog
        closeLabel="取消"
        size="wide"
        error={dialogError}
        open={panel === 'generate'}
        onClose={() => openPanel(null)}
        busy={saving}
        title="批量生成"
        footer={
          <Button
            variant="primary"
            loading={saving}
            onClick={() =>
              void (generationKind === 'material'
                ? generateMaterials()
                : generateSpiritSeeds())
            }
          >
            生成并发布
          </Button>
        }
      >
        <Fieldset.Root disabled={saving} className="space-y-5">
          <SelectField
            label="生成内容"
            value={generationKind}
            onValueChange={setGenerationKind}
          >
            <SelectOption value="material">材料</SelectOption>
            <SelectOption value="seed">灵种</SelectOption>
          </SelectField>
          {generationKind === 'material' ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <InputField
                label="生成数量"
                value={generateCount}
                onValueChange={setGenerateCount}
              />
              <SelectField
                label="材料种类"
                value={generateType}
                onValueChange={(v) => setGenerateType(v as typeof generateType)}
              >
                {INVENTORY_MATERIAL_TYPES.map((v) => (
                  <SelectOption key={v} value={v}>
                    {MATERIAL_TYPE_NAMES[v]}
                  </SelectOption>
                ))}
              </SelectField>
              <SelectField
                label="生成品阶"
                value={generateQuality}
                onValueChange={(v) =>
                  setGenerateQuality(v as typeof generateQuality)
                }
              >
                {QUALITY_VALUES.map((v) => (
                  <SelectOption key={v}>{v}</SelectOption>
                ))}
              </SelectField>
              <InputField
                label="生成种子（可留空）"
                value={generateSeed}
                onValueChange={setGenerateSeed}
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <InputField
                label="灵种数量"
                value={seedGenerateCount}
                onValueChange={setSeedGenerateCount}
              />
              <SelectField
                label="灵种品阶"
                value={seedGenerateQuality}
                onValueChange={(v) => {
                  const quality = v as Quality;
                  setSeedGenerateQuality(quality);
                  if (
                    !getSpiritGardenSeedCandidates(quality).some(
                      (species) => species.element === seedGenerateElement,
                    )
                  )
                    setSeedGenerateElement('');
                }}
              >
                {QUALITY_VALUES.map((v) => (
                  <SelectOption key={v}>{v}</SelectOption>
                ))}
              </SelectField>
              <SelectField
                label="灵种五行"
                value={seedGenerateElement}
                onValueChange={setSeedGenerateElement}
              >
                <SelectOption value="">随机</SelectOption>
                {ELEMENT_VALUES.filter((element) =>
                  seedGenerateCandidates.some(
                    (species) => species.element === element,
                  ),
                ).map((element) => (
                  <SelectOption key={element}>{element}</SelectOption>
                ))}
              </SelectField>
            </div>
          )}
        </Fieldset.Root>
      </AdminDialog>
      <AdminDialog
        closeLabel="取消"
        error={dialogError}
        open={panel === 'daily'}
        onClose={() => openPanel(null)}
        busy={dailySettingsSaving}
        title="每日生成设置"
        footer={
          <Button
            variant="primary"
            disabled={dailyLoadFailed || dailySettingsLoading}
            loading={dailySettingsSaving}
            onClick={() => void saveDailySettings()}
          >
            保存设置
          </Button>
        }
      >
        <Fieldset.Root
          disabled={
            dailyLoadFailed || dailySettingsLoading || dailySettingsSaving
          }
        >
          <div className="flex flex-wrap items-center gap-3">
            <label>
              <Checkbox
                checked={dailySettings.enabled}
                disabled={dailyLoadFailed || dailySettingsLoading}
                onCheckedChange={(checked) =>
                  setDailySettings((s) => ({ ...s, enabled: checked }))
                }
              />{' '}
              每日生成材料
            </label>
            <InputField
              label="每日数量"
              value={String(dailySettings.count)}
              onValueChange={(v) =>
                setDailySettings((s) => ({ ...s, count: Number(v) }))
              }
            />
          </div>
        </Fieldset.Root>
      </AdminDialog>
    </div>
  );
}
