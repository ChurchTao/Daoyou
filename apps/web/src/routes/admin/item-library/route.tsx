import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { InputField } from '@app/components/design-system/input';
import { Notice } from '@app/components/design-system/notice';
import { Pagination } from '@app/components/design-system/pagination';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import {
  InventoryGrid,
  ItemSlot,
} from '@app/components/feature/items/ItemSlot';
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
      setItems(data.items ?? []);
      setTotalPages(data.totalPages ?? 1);
    },
    [page, query, statusFilter, materialFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        await loadItems(controller.signal);
      } catch (error) {
        if (!controller.signal.aborted)
          addToast({
            title: error instanceof Error ? error.message : '加载材料库失败',
            type: 'danger',
          });
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadItems, addToast]);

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
      await loadItems();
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
      await loadItems();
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
      await loadItems();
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
      await loadItems();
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

  const available = items.flatMap((entry) => {
    try {
      return [{ entry, item: rewardDisplayItem(libraryMaterialGrant(entry)) }];
    } catch {
      return [];
    }
  });
  const unavailable = items.filter(
    (entry) => !available.some((value) => value.entry.id === entry.id),
  );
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
      <div className="flex flex-wrap items-end gap-4">
        <InputField
          label="搜索材料"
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
          label="状态"
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
        >
          <SelectOption value="published">已发布</SelectOption>
          <SelectOption value="archived">已归档</SelectOption>
        </SelectField>
      </div>
      {loading ? (
        <Notice>加载中…</Notice>
      ) : (
        <>
          {!available.length && (
            <ContentState kind="no-results">
              当前条件下没有可用材料
            </ContentState>
          )}
          <InventoryGrid className="grid-cols-3 sm:grid-cols-6 lg:grid-cols-8">
            {available.map(({ entry, item }) => (
              <ItemSlot key={entry.id} item={item} quantityLabel="库存">
                {(close) => (
                  <Button
                    onClick={() => {
                      close();
                      setDraft(entryToDraft(entry));
                      openPanel('edit');
                    }}
                  >
                    编辑材料
                  </Button>
                )}
              </ItemSlot>
            ))}
          </InventoryGrid>
          {unavailable.length > 0 && (
            <Disclosure className="text-ink-secondary border-ink/10 border-t pt-4 text-sm">
              <DisclosureSummary>
                本页另有 {unavailable.length} 项弃用材料
              </DisclosureSummary>
              <p className="mt-2">这些旧材料不能用于新版发放。</p>
              <ul className="mt-2 space-y-1">
                {unavailable.map((entry) => (
                  <li key={entry.id}>{entry.name}</li>
                ))}
              </ul>
            </Disclosure>
          )}
        </>
      )}
      <Pagination.Root className="border-ink/10 border-t pt-3">
        <Pagination.Previous
          disabled={loading || page <= 1}
          onClick={() => setPage((p) => p - 1)}
        />
        <Pagination.Count>
          {page} / {totalPages}
        </Pagination.Count>
        <Pagination.Next
          disabled={loading || page >= totalPages}
          onClick={() => setPage((p) => p + 1)}
        />
      </Pagination.Root>
      <AdminDialog
        error={dialogError}
        open={panel === 'edit'}
        onClose={() => openPanel(null)}
        busy={saving}
        title={draft.rowId ? '编辑材料' : '新增材料'}
        footer={
          <>
            {draft.rowId && draft.status !== 'archived' && (
              <Button
                disabled={saving}
                className="mr-auto"
                onClick={() => void archive()}
              >
                归档材料
              </Button>
            )}
            <Button disabled={saving} onClick={() => openPanel(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void save()}
            >
              保存材料
            </Button>
          </>
        }
      >
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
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
          <InputField
            label="描述"
            value={draft.description}
            disabled={draft.materialType === 'seed'}
            onValueChange={(v) => setDraftField('description', v)}
          />
        </fieldset>
      </AdminDialog>
      <AdminDialog
        error={dialogError}
        open={panel === 'generate'}
        onClose={() => openPanel(null)}
        busy={saving}
        title="批量生成"
        footer={
          <>
            <Button disabled={saving} onClick={() => openPanel(null)}>
              取消
            </Button>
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
          </>
        }
      >
        <fieldset disabled={saving} className="space-y-5">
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
        </fieldset>
      </AdminDialog>
      <AdminDialog
        error={dialogError}
        open={panel === 'daily'}
        onClose={() => openPanel(null)}
        busy={dailySettingsSaving}
        title="每日生成设置"
        footer={
          <>
            <Button
              disabled={dailySettingsSaving}
              onClick={() => openPanel(null)}
            >
              取消
            </Button>
            <Button
              variant="primary"
              disabled={dailySettingsLoading}
              loading={dailySettingsSaving}
              onClick={() => void saveDailySettings()}
            >
              保存设置
            </Button>
          </>
        }
      >
        <fieldset disabled={dailySettingsLoading || dailySettingsSaving}>
          <div className="flex flex-wrap items-center gap-3">
            <label>
              <Checkbox
                checked={dailySettings.enabled}
                disabled={dailySettingsLoading}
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
        </fieldset>
      </AdminDialog>
    </div>
  );
}
