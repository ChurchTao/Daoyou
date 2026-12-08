import { Notice } from '@app/components/design-system/notice';
import { Button } from '@app/components/design-system/button';
import { InputField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import {
  InventoryGrid,
  ItemSlot,
} from '@app/components/feature/items/ItemSlot';
import { apiFetch } from '@app/lib/api/fetch';
import { QUALITY_VALUES } from '@daoyou/constants/qualities';
import { DAO_EQUIPMENT_TEMPLATES_V1 } from '@daoyou/game-content/equipment/base';
import { DAO_WEAPONS } from '@daoyou/game-content/equipment/weapons';
import { formationManual } from '@daoyou/game-content/formations';
import { FormationIdSchema } from '@daoyou/game-domain/formations';
import { findMysteryBag } from '@daoyou/game-content/items/mystery-bags';
import { ITEM_DEFINITIONS } from '@daoyou/game-content/items';
import { TALISMAN_SCENARIO_OPTIONS } from '@daoyou/game-domain/consumables';
import { OPEN_EQUIPMENT_LEVELS } from '@daoyou/game-domain/equipment';
import type { ItemGrant } from '@daoyou/game-domain/inventory';
import {
  INVENTORY_MATERIAL_TYPES,
  MATERIAL_TYPE_NAMES,
  seedFactsOf,
} from '@daoyou/game-domain/inventory';
import type { ItemLibraryEntry } from '@daoyou/game-domain/items/catalog';
import { ALCHEMY_PROPERTY_LABELS } from '@daoyou/game-rules/alchemy';
import { equipmentRealm } from '@daoyou/game-rules/equipment/forging';
import {
  libraryMaterialGrant,
  rewardDisplayItem,
  RewardItemSchema,
} from '@daoyou/game-rules/rewards/materials';
import {
  buildSpiritGardenSeed,
  SPIRIT_GARDEN_SPECIES,
} from '@daoyou/game-rules/spirit-field';
import { useEffect, useState } from 'react';
import { AdminDialog } from './AdminDialog';

const spiritGardenSeeds: ItemGrant[] = SPIRIT_GARDEN_SPECIES.map((species) => ({
  definitionId: 'seed.v1',
  quantity: 1,
  instanceData: seedFactsOf(buildSpiritGardenSeed(species.id, species.quality)),
}));

const kinds = {
  beast_book: '传承灵印',
  beast_refinement: '归元灵露',
  beast_rejuvenation: '化生果',
  beast_lure: '引妖香',
  mystery_bag: '神秘储物袋',
  manual_jade: '功法玉简',
  formation_manual: '阵法秘籍',
  blueprint: '图纸',
  inscription: '阵纹',
  material: '材料',
  seed: '灵种',
  pill: '丹药',
  spirit_fruit: '灵果',
  talisman: '符箓',
  equipment: '道装',
};
const families = {
  healing: '疗伤',
  mana: '回元',
  detox: '解毒',
  cultivation: '修为',
  beast_cultivation: '灵兽修为',
  insight: '感悟',
  breakthrough: '突破',
  tempering: '淬体',
  marrow_wash: '洗髓',
  longevity: '延寿',
  hybrid: '复合',
};
export function RewardItemPicker({
  onSelect,
  disabled = false,
  label = '选择道具',
}: {
  onSelect: (item: ItemGrant) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<keyof typeof kinds>('beast_book');
  const [query, setQuery] = useState('');
  const [materialType, setMaterialType] = useState<string>('herb');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [materials, setMaterials] = useState<ItemGrant[]>([]);
  const [generated, setGenerated] = useState<
    Array<{ kind: string; item: ItemGrant }>
  >([]);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [quality, setQuality] = useState<string>('凡品');
  const [effect, setEffect] = useState('restore_hp');
  const [secondary, setSecondary] = useState('');
  const [tertiary, setTertiary] = useState('');
  const [appearance, setAppearance] = useState('middle');
  const [family, setFamily] = useState('healing');
  const [scenario, setScenario] = useState<string>(
    TALISMAN_SCENARIO_OPTIONS[0].value,
  );
  const [templateId, setTemplateId] = useState<string>(
    DAO_EQUIPMENT_TEMPLATES_V1[0].id,
  );
  const [level, setLevel] = useState('10');
  const [baseQuality, setBaseQuality] = useState('0');
  const [weapon, setWeapon] = useState('sword');
  const isGenerator = [
    'pill',
    'spirit_fruit',
    'talisman',
    'equipment',
  ].includes(kind);
  const isLibrary = kind === 'material';
  useEffect(() => {
    if (!open || !isLibrary) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPending(true);
      setError('');
      setMaterials([]);
      try {
        const params = new URLSearchParams({
          type: 'material',
          status: 'published',
          page: String(page),
          pageSize: '24',
          q: query,
          materialType,
        });
        const response = await apiFetch(`/api/admin/item-library?${params}`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? '加载失败');
        const grants: ItemGrant[] = [];
        for (const entry of data.items as ItemLibraryEntry[]) {
          try {
            const grant = libraryMaterialGrant(entry);
            if (grant.definitionId === 'material.v1') grants.push(grant);
          } catch {
            /* Historical unsupported materials are not selectable. */
          }
        }
        if (!controller.signal.aborted) {
          setMaterials(grants);
          setPages(data.totalPages ?? 1);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : '加载失败');
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, isLibrary, kind, query, page, materialType]);
  const catalogue: ItemGrant[] =
    kind === 'seed'
      ? spiritGardenSeeds
      : kind === 'formation_manual'
        ? FormationIdSchema.options.map(formationManual)
        : isGenerator
          ? generated
              .filter((entry) => entry.kind === kind)
              .map((entry) => entry.item)
          : ITEM_DEFINITIONS.filter((d) => d.kind === kind).map((d) => ({
              definitionId: d.id,
              quantity: 1,
            }));
  const filtered = catalogue.filter((item) =>
    rewardDisplayItem(item).name.includes(query) ||
    (kind === 'mystery_bag' && findMysteryBag(item.definitionId)?.bagType.includes(query)),
  );
  const totalPages = isLibrary
    ? pages
    : Math.max(1, Math.ceil(filtered.length / 24));
  const items = isLibrary
    ? materials
    : filtered.slice((page - 1) * 24, page * 24);
  function select(item: ItemGrant) {
    onSelect(RewardItemSchema.parse(item));
    setOpen(false);
  }
  async function generate() {
    setPending(true);
    setError('');

    try {
      const input =
        kind === 'equipment'
          ? {
              kind,
              templateId,
              equipmentLevel: Number(level),
              baseQuality: Number(baseQuality),
              ...(templateId.includes('.weapon.')
                ? { weaponType: weapon }
                : {}),
            }
          : kind === 'talisman'
            ? { kind, scenario }
            : kind === 'spirit_fruit'
              ? { kind, name, quality, family }
              : {
                  kind,
                  name,
                  quality,
                  effects: [effect, secondary, tertiary].filter(Boolean),
                  appearance,
                };
      const response = await apiFetch('/api/admin/reward-items/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '生成失败');
      const item = RewardItemSchema.parse(data.item);
      setGenerated((previous) => [{ kind, item }, ...previous]);
      setQuery('');
      setPage(1);
      setCreating(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成失败');
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <AdminDialog
        open={open}
        onClose={() => {
          setOpen(false);
          setCreating(false);
        }}
        title={creating ? `生成${kinds[kind]}` : '选择道具'}
        wide
        busy={pending}
        footer={
          creating ? (
            <>
              <Button disabled={pending} onClick={() => setCreating(false)}>
                返回道具列表
              </Button>
              <Button
                variant="primary"
                loading={pending}
                onClick={() => void generate()}
              >
                生成并预览
              </Button>
            </>
          ) : (
            <span className="text-ink-secondary mr-auto text-sm">
              点击物品格查看详情，在预览中选择。
            </span>
          )
        }
      >
        <div className="space-y-4">
          {!creating ? (
            <>
              <div
                className="flex flex-wrap gap-x-4 gap-y-2"
                role="group"
                aria-label="道具分类"
              >
                {Object.entries(kinds).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={kind === value}
                    disabled={pending}
                    className={`border-b-2 py-1 text-sm ${kind === value ? 'border-crimson text-crimson font-semibold' : 'text-ink-secondary hover:text-ink border-transparent'}`}
                    onClick={() => {
                      setKind(value as keyof typeof kinds);
                      setPage(1);
                      setQuery('');
                      setMaterials([]);
                      setError('');
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <InputField
                  label="搜索道具"
                  value={query}
                  onValueChange={(v) => {
                    setQuery(v);
                    setPage(1);
                  }}
                />
                {kind === 'material' && (
                  <SelectField
                    label="材料种类"
                    value={materialType}
                    onValueChange={(v) => {
                      setMaterialType(v);
                      setPage(1);
                    }}
                  >
                    {INVENTORY_MATERIAL_TYPES.map((v) => (
                      <SelectOption key={v} value={v}>
                        {MATERIAL_TYPE_NAMES[v]}
                      </SelectOption>
                    ))}
                  </SelectField>
                )}
                {isGenerator && (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setCreating(true);
                      setError('');
                    }}
                  >
                    生成{kinds[kind]}
                  </Button>
                )}
              </div>
              {pending ? (
                <Notice>加载中…</Notice>
              ) : (
                <InventoryGrid className="grid-cols-3 sm:grid-cols-6">
                  {items.map((item, index) => (
                    <ItemSlot
                      key={`${kind}-${page}-${index}`}
                      item={rewardDisplayItem(item)}
                      quantityLabel="奖励"
                    >
                      {(close) => (
                        <Button
                          variant="primary"
                          onClick={() => {
                            close();
                            select(item);
                          }}
                        >
                          选择此物
                        </Button>
                      )}
                    </ItemSlot>
                  ))}
                </InventoryGrid>
              )}
              {!pending && !items.length && (
                <div className="text-ink-secondary py-10 text-center text-sm">
                  {isGenerator &&
                  !generated.some((entry) => entry.kind === kind)
                    ? `尚未生成${kinds[kind]}，生成后将在这里预览与选择。`
                    : '没有匹配的道具'}
                </div>
              )}
              {totalPages > 1 && (
                <div className="border-ink/10 flex items-center justify-between border-t pt-3">
                  <Button
                    disabled={page <= 1 || pending}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    上一页
                  </Button>
                  <span className="font-mono text-sm">
                    {page} / {totalPages}
                  </span>
                  <Button
                    disabled={page >= totalPages || pending}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    下一页
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
              <fieldset
                disabled={pending}
                className="grid gap-3 sm:grid-cols-2"
              >
                {(kind === 'pill' || kind === 'spirit_fruit') && (
                  <>
                    <InputField
                      label="名称"
                      value={name}
                      onValueChange={setName}
                    />
                    <SelectField
                      label="品质"
                      value={quality}
                      onValueChange={setQuality}
                    >
                      {QUALITY_VALUES.map((q) => (
                        <SelectOption key={q}>{q}</SelectOption>
                      ))}
                    </SelectField>
                  </>
                )}
                {kind === 'pill' && (
                  <>
                    {[
                      ['主药效', effect, setEffect],
                      ['辅药效', secondary, setSecondary],
                      ['第三药效', tertiary, setTertiary],
                    ].map(([label, value, setter], i) => (
                      <SelectField
                        key={i}
                        label={label as string}
                        value={value as string}
                        onValueChange={setter as (v: string) => void}
                      >
                        {i > 0 && <SelectOption value="">无</SelectOption>}
                        {Object.entries(ALCHEMY_PROPERTY_LABELS).map(
                          ([v, l]) => (
                            <SelectOption key={v} value={v}>
                              {l}
                            </SelectOption>
                          ),
                        )}
                      </SelectField>
                    ))}
                    <SelectField
                      label="品相"
                      value={appearance}
                      onValueChange={setAppearance}
                    >
                      {Object.entries({
                        low: '下品',
                        middle: '中品',
                        high: '上品',
                        perfect: '极品',
                      }).map(([v, l]) => (
                        <SelectOption key={v} value={v}>
                          {l}
                        </SelectOption>
                      ))}
                    </SelectField>
                  </>
                )}
                {kind === 'spirit_fruit' && (
                  <SelectField
                    label="果效"
                    value={family}
                    onValueChange={setFamily}
                  >
                    {Object.entries(families).map(([v, l]) => (
                      <SelectOption key={v} value={v}>
                        {l}
                      </SelectOption>
                    ))}
                  </SelectField>
                )}
                {kind === 'talisman' && (
                  <SelectField
                    label="用途"
                    value={scenario}
                    onValueChange={setScenario}
                  >
                    {TALISMAN_SCENARIO_OPTIONS.map((o) => (
                      <SelectOption key={o.value} value={o.value}>
                        {o.label}
                      </SelectOption>
                    ))}
                  </SelectField>
                )}
                {kind === 'equipment' && (
                  <>
                    <SelectField
                      label="部位"
                      value={templateId}
                      onValueChange={setTemplateId}
                    >
                      {DAO_EQUIPMENT_TEMPLATES_V1.map((t) => (
                        <SelectOption key={t.id} value={t.id}>
                          {t.name}
                        </SelectOption>
                      ))}
                    </SelectField>
                    <SelectField
                      label="境界"
                      value={level}
                      onValueChange={setLevel}
                    >
                      {OPEN_EQUIPMENT_LEVELS.map((l) => (
                        <SelectOption key={l} value={l}>
                          {equipmentRealm(l).realm}
                        </SelectOption>
                      ))}
                    </SelectField>
                    <InputField
                      label="材料品阶进度（0～1）"
                      value={baseQuality}
                      onValueChange={setBaseQuality}
                    />
                    {templateId.includes('.weapon.') && (
                      <SelectField
                        label="器形"
                        value={weapon}
                        onValueChange={setWeapon}
                      >
                        {Object.entries(DAO_WEAPONS).map(([v, d]) => (
                          <SelectOption key={v} value={v}>
                            {d.name}
                          </SelectOption>
                        ))}
                      </SelectField>
                    )}
                  </>
                )}
              </fieldset>
            </>
          )}
          {error && <Notice tone="warning">{error}</Notice>}
        </div>
      </AdminDialog>
    </>
  );
}
