import { ContentState } from '@app/components/design-system/content-state';
import {
  Tabs,
  TabStrip,
  type TabItem,
} from '@app/components/design-system/tabs';
import type { Preview } from '@app/routes/transfer/preview';
import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import { BEAST_SPECIES } from '@daoyou/game-content/beasts';
import { findItemDefinition } from '@daoyou/game-content/items';
import { CHARACTER_MANUALS_V1 } from '@daoyou/game-content/manuals';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { CHARACTER_ATTRIBUTE_LABELS } from '@daoyou/game-domain/character';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import {
  DAO_EQUIPMENT_SLOTS,
  EQUIPMENT_SLOT_NAMES,
} from '@daoyou/game-domain/equipment';
import { getLevelRealmStage } from '@daoyou/game-domain/progression';
import { getBodyCultivationSummary } from '@daoyou/game-rules/body-cultivation/progress';
import {
  TRANSFER_BAG_SLOTS,
  TRANSFER_BEAST_LIMIT,
  TRANSFER_SECT_METHOD_LOSS,
  TRANSFER_STONE_LIMIT,
} from '@daoyou/game-rules/transfer';
import { useState, type ReactNode } from 'react';

const manualNames = new Map(
  CHARACTER_MANUALS_V1.map(({ id, name }) => [id, name]),
);
const speciesNames = new Map(
  BEAST_SPECIES.map(({ id, name }) => [id as string, name]),
);
const slotNames = new Map<string, string>(
  DAO_EQUIPMENT_SLOTS.map((slot) => [slot, EQUIPMENT_SLOT_NAMES[slot]]),
);
const sects = new Map(Object.entries(COMBAT_V6_SECT_DEFINITIONS));
const sections: TabItem[] = [
  { value: 'character', label: '角色总览' },
  { value: 'assets', label: '物品与灵兽' },
  { value: 'training', label: '功法与宗门' },
];

const numberFormat = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 6,
});

function amount(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value)
    ? numberFormat.format(value)
    : '—';
}

function Numeric({ value }: { value: unknown }) {
  return <span className="font-mono tabular-nums">{amount(value)}</span>;
}

function isWorn(item: Preview['items'][number]) {
  return item.location === 'equipped' || Boolean(item.equipmentSlot);
}

function SummaryFact({
  name,
  value,
  limit,
  unit,
}: {
  name: string;
  value: number;
  limit?: number;
  unit?: string;
}) {
  return (
    <div className="min-w-0 px-3 py-2.5 sm:px-4">
      <dt className="text-ink-secondary text-sm">{name}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1 font-mono tabular-nums">
        <span className="text-lg font-semibold tracking-tight">
          {amount(value)}
        </span>
        {limit !== undefined && (
          <span className="text-ink-secondary text-xs">/ {amount(limit)}</span>
        )}
        {unit && (
          <span className="text-ink-secondary font-sans text-xs">{unit}</span>
        )}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h4 className="font-semibold">{title}</h4>
      {children}
    </section>
  );
}

function Facts({
  entries,
}: {
  entries: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="border-ink/10 grid grid-cols-2 gap-x-4 gap-y-3 border-y py-3 sm:grid-cols-3">
      {entries.map(({ label, value }) => (
        <div key={label} className="min-w-0">
          <dt className="text-ink-secondary text-xs">{label}</dt>
          <dd className="mt-0.5 text-sm font-medium wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ReviewTable({
  label,
  columns,
  rows,
  empty,
}: {
  label: string;
  columns: string[];
  rows: { id: string; cells: ReactNode[] }[];
  empty: string;
}) {
  if (!rows.length)
    return <p className="text-ink-secondary text-sm">{empty}</p>;
  return (
    <table
      aria-label={label}
      className="border-ink/10 w-full table-fixed border-y text-sm"
    >
      <thead className="bg-ink/4 text-ink-secondary text-xs">
        <tr>
          {columns.map((column, index) => (
            <th
              key={column}
              scope="col"
              className={
                index === 0
                  ? 'w-[52%] p-2 text-left font-medium'
                  : 'p-2 text-right font-medium'
              }
            >
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-ink/10 divide-y">
        {rows.map(({ id, cells }) => (
          <tr key={id}>
            {cells.map((cell, index) =>
              index === 0 ? (
                <th
                  key={columns[index]}
                  scope="row"
                  className="p-2 text-left align-top font-medium wrap-anywhere"
                >
                  {cell}
                </th>
              ) : (
                <td
                  key={columns[index]}
                  className="p-2 text-right align-top wrap-anywhere"
                >
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RecordId({ children }: { children: ReactNode }) {
  return (
    <span className="text-ink-secondary mt-0.5 block font-mono text-xs font-normal wrap-anywhere">
      {children}
    </span>
  );
}

function CharacterPreview({ preview }: { preview: Preview }) {
  const tracks = preview.condition?.tracks;
  const realm = REALM_VALUES.find(
    (value): value is RealmType => value === preview.realm,
  );
  const body =
    tracks && typeof tracks === 'object' && 'bodyCultivation' in tracks
      ? getBodyCultivationSummary(
          preview.condition as unknown as CultivatorCondition,
          { cultivatorRealm: realm },
        )
      : null;
  return (
    <>
      <Section title="修为与属性">
        <Facts
          entries={[
            {
              label: '年龄 / 寿元（年）',
              value: (
                <span className="font-mono">
                  {amount(preview.age)} / {amount(preview.lifespan)}
                </span>
              ),
            },
            {
              label: '修为',
              value: (
                <Numeric value={preview.cultivationProgress?.cultivation_exp} />
              ),
            },
            {
              label: '感悟',
              value: (
                <Numeric
                  value={preview.cultivationProgress?.comprehension_insight}
                />
              ),
            },
            ...Object.entries(CHARACTER_ATTRIBUTE_LABELS).map(
              ([key, label]) => ({
                label,
                value: <Numeric value={preview.attributes?.[key]} />,
              }),
            ),
            {
              label: '未分配属性点',
              value: <Numeric value={preview.unallocatedAttributePoints} />,
            },
          ]}
        />
      </Section>
      <Section title="灵根与命格">
        <ReviewTable
          label="灵根"
          columns={['灵根', '品级', '强度', '后天增益']}
          rows={(preview.roots ?? []).map((root, index) => ({
            id: `${root.element}-${index}`,
            cells: [
              root.element,
              root.grade ?? '—',
              <Numeric value={root.strength} />,
              <Numeric value={root.marrowWashBonus} />,
            ],
          }))}
          empty="无灵根记录"
        />
        {preview.fates?.length ? (
          <ul className="divide-ink/10 border-ink/10 divide-y border-y text-sm">
            {preview.fates.map((fate, index) => (
              <li key={`${fate.name}-${index}`} className="px-2 py-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0 font-medium wrap-anywhere">
                    {fate.name}
                  </span>
                  <span className="text-ink-secondary">{fate.quality}</span>
                </div>
                {fate.description && (
                  <p className="text-ink-secondary mt-1 wrap-anywhere whitespace-pre-wrap">
                    {fate.description}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <ContentState kind="empty">无先天命格记录</ContentState>
        )}
      </Section>
      <Section title="肉身与剧情">
        {body ? (
          <ReviewTable
            label={`肉身修炼 · ${body.realm.label}`}
            columns={['炼体轨道', '等级', '进度']}
            rows={body.tracks.map((track) => ({
              id: track.key,
              cells: [
                track.name,
                <Numeric value={track.level} />,
                <span className="font-mono">
                  {amount(track.progress)} / {amount(track.threshold)}
                </span>,
              ],
            }))}
            empty="无炼体记录"
          />
        ) : (
          <p className="text-ink-secondary text-sm">无炼体记录</p>
        )}
        <p className="text-ink-secondary text-sm">
          随角色迁移的剧情记录 <Numeric value={preview.storyReceiptCount} /> 条
        </p>
      </Section>
    </>
  );
}

function AssetsPreview({
  items,
  beasts,
}: {
  items: Preview['items'];
  beasts: Preview['beasts'];
}) {
  return (
    <>
      {[
        { title: '穿戴道装', items: items.filter(isWorn) },
        {
          title: '随身背包',
          items: items
            .filter((item) => !isWorn(item))
            .sort((left, right) => (left.slot ?? -1) - (right.slot ?? -1)),
        },
      ].map((group) => (
        <Section key={group.title} title={group.title}>
          <ReviewTable
            label={group.title}
            columns={['物品 / 定义 ID', '位置', '数量']}
            rows={group.items.map((item, index) => ({
              id: `${item.definitionId}-${index}`,
              cells: [
                <>
                  {item.name ??
                    findItemDefinition(item.definitionId)?.name ??
                    item.definitionId}
                  {item.equipmentLevel != null && (
                    <span className="text-ink-secondary block text-xs font-normal">
                      {getLevelRealmStage(item.equipmentLevel).label}
                      {' · 物品等级 '}
                      <Numeric value={item.equipmentLevel} />
                      {item.baseQuality != null && (
                        <>
                          {' '}
                          · 基础品质 <Numeric value={item.baseQuality} />
                        </>
                      )}
                    </span>
                  )}
                  <RecordId>{item.definitionId}</RecordId>
                </>,
                item.equipmentSlot ? (
                  (slotNames.get(item.equipmentSlot) ?? item.equipmentSlot)
                ) : item.slot != null ? (
                  <Numeric value={item.slot + 1} />
                ) : (
                  '—'
                ),
                <Numeric value={item.quantity} />,
              ],
            }))}
            empty="无物品"
          />
        </Section>
      ))}
      <Section title="随行灵兽">
        <ReviewTable
          label="随行灵兽"
          columns={['灵兽 / 物种', '等级', '成长']}
          rows={beasts.map((beast, index) => {
            const species = speciesNames.get(beast.speciesId);
            return {
              id: `${beast.speciesId}-${index}`,
              cells: [
                <>
                  {beast.name || species || beast.speciesId}
                  <RecordId>
                    {species
                      ? `${species} · ${beast.speciesId}`
                      : beast.speciesId}
                  </RecordId>
                </>,
                <Numeric value={beast.level} />,
                <Numeric value={beast.growth} />,
              ],
            };
          })}
          empty="无随行灵兽"
        />
      </Section>
    </>
  );
}

function TrainingPreview({ preview }: { preview: Preview }) {
  const sect = sects.get(preview.sectId ?? '');
  const progress = preview.sect;
  const activePath = sect?.paths.find(
    ({ id }) => id === progress?.activePathId,
  );
  const slots = new Map(
    preview.manualSlots?.map(({ manualId, slot }) => [manualId, slot]),
  );
  return (
    <>
      <Section title="个人功法">
        <ReviewTable
          label="个人功法"
          columns={['功法 / 定义 ID', '层数', '开放至', '槽位']}
          rows={(preview.manuals ?? []).map((manual) => ({
            id: manual.id,
            cells: [
              <>
                {manualNames.get(manual.id) ?? manual.id}
                <RecordId>{manual.id}</RecordId>
              </>,
              <Numeric value={manual.level} />,
              <Numeric value={manual.unlockedLevel} />,
              <Numeric value={slots.get(manual.id)} />,
            ],
          }))}
          empty="无个人功法记录"
        />
      </Section>
      <Section title="宗门传承">
        {progress ? (
          <>
            <p className="text-ink-secondary text-sm">
              心法已按每门降 {TRANSFER_SECT_METHOD_LOSS} 级计算，最低保留 1
              级。宗门职位、阶位和贡献会重置。
            </p>
            <Facts
              entries={[
                { label: '宗门', value: sect?.name ?? preview.sectId },
                {
                  label: '当前流派',
                  value: activePath?.name ?? progress.activePathId,
                },
                {
                  label: '经脉层数',
                  value: <Numeric value={progress.meridianDepth} />,
                },
              ]}
            />
            <ReviewTable
              label="宗门心法"
              columns={['心法 / 定义 ID', '转入后等级']}
              rows={Object.entries(progress.methods).map(([id, level]) => ({
                id,
                cells: [
                  <>
                    {sect?.methods.find((method) => method.id === id)?.name ??
                      id}
                    <RecordId>{id}</RecordId>
                  </>,
                  <Numeric value={level} />,
                ],
              }))}
              empty="无宗门心法记录"
            />
          </>
        ) : (
          <p className="text-ink-secondary text-sm">无宗门传承记录</p>
        )}
      </Section>
    </>
  );
}

function ArrivalSummary({ preview }: { preview: Preview }) {
  const bagCount = (preview.items ?? []).filter((item) => !isWorn(item)).length;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h4 className="text-sm font-semibold">转入后资产</h4>
          <p className="text-ink-secondary text-xs">数量 / 携带上限</p>
        </div>
        <dl className="border-ink/10 bg-ink/3 grid grid-cols-2 rounded-md border sm:grid-cols-3 md:grid-cols-[minmax(0,1.65fr)_repeat(4,minmax(0,1fr))]">
          <SummaryFact
            name="灵石"
            value={preview.spiritStones}
            limit={TRANSFER_STONE_LIMIT}
          />
          <SummaryFact
            name="背包"
            value={bagCount}
            limit={TRANSFER_BAG_SLOTS}
            unit="格"
          />
          <SummaryFact
            name="灵兽"
            value={preview.beastCount}
            limit={TRANSFER_BEAST_LIMIT}
            unit="只"
          />
          <SummaryFact
            name="穿戴道装"
            value={preview.equippedCount}
            unit="件"
          />
          <SummaryFact name="个人功法" value={preview.manualCount} unit="门" />
        </dl>
      </div>
      <p className="border-ink/15 text-ink-secondary border-l-2 pl-3 text-sm">
        角色声望会重置。
        {preview.sect && '宗门心法会降级，职位、阶位和贡献会重置。'}
      </p>
    </div>
  );
}

export function ReviewPreview({ preview }: { preview: Preview }) {
  const [section, setSection] = useState('character');

  return (
    <div className="space-y-4">
      <Tabs.Root value={section} onValueChange={setSection}>
        <TabStrip label="申请详情" options={sections} />
        <Tabs.Panel value={section}>
          <div className="space-y-5">
            {section === 'character' && (
              <>
                <ArrivalSummary preview={preview} />
                <CharacterPreview preview={preview} />
              </>
            )}
            {section === 'assets' && (
              <AssetsPreview
                items={preview.items ?? []}
                beasts={preview.beasts ?? []}
              />
            )}
            {section === 'training' && <TrainingPreview preview={preview} />}
          </div>
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
