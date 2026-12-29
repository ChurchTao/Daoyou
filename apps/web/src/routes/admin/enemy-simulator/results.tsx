import { Button } from '@app/components/design-system/button';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Progress } from '@app/components/design-system/progress';
import { HorizontalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { GameIcon } from '@app/components/ui/GameIcon';

import type {
  AdminEnemyExample,
  AdminEnemyFrequency,
  AdminEnemySimulationResult,
  AdminEnemySimulatorCatalog,
} from '@daoyou/contracts/admin/enemy-simulator';
import { combatDescriptionText } from '@daoyou/game-content/combat/terms';
import { ENEMY_TRAINING_STATS } from '@daoyou/game-domain/combat/enemies';
import { useState } from 'react';

type Attrs = AdminEnemyExample['unit']['attrs'];
type Stat = keyof Attrs;
type Action = AdminEnemyExample['plan']['actions'][number];
type Skill = AdminEnemySimulationResult['skills'][number];
type Status = AdminEnemySimulationResult['statuses'][number];

const names: Partial<Record<Stat, string>> = {
  maxHp: '气血上限',
  maxMp: '法力上限',
  physicalAtk: '物攻',
  magicAtk: '法攻',
  physicalDef: '物防',
  magicDef: '法防',
  speed: '速度',
  hit: '命中',
  dodge: '闪避',
  healPower: '治疗强度',
  critRate: '物理暴击',
  spellCritRate: '法术暴击',
  physicalFuryRate: '物理狂暴',
  sealHit: '封印命中',
  sealResist: '抗封',
  attackCultivate: '攻修',
  defenseCultivate: '防修',
  spellCultivate: '法修',
  resistSpellCultivate: '抗修',
};
const scaleNames: Record<string, string | undefined> = {
  ...names,
  physicalAttackMargin: '物攻差额',
  magicAttackMargin: '法攻差额',
};
const mainStats = [
  'maxHp',
  'maxMp',
  'physicalAtk',
  'magicAtk',
  'physicalDef',
  'magicDef',
  'speed',
] as const;
const allStats = Object.keys(names) as Stat[];
const extraStats = allStats.filter(
  (id) => !mainStats.some((key) => key === id),
);
const formatNumber = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
});
const formatPercent = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  maximumFractionDigits: 2,
});

function formatStat(stat: Stat, value?: number) {
  if (value === undefined) return '—';
  return stat.endsWith('Rate')
    ? formatPercent.format(value)
    : formatNumber.format(value);
}

function range(stat: Stat, min: Attrs, max: Attrs) {
  return min[stat] === max[stat]
    ? formatStat(stat, min[stat])
    : `${formatStat(stat, min[stat])}–${formatStat(stat, max[stat])}`;
}

function StatTable<T extends Stat>({
  ids,
  columns,
}: {
  ids: readonly T[];
  columns: Array<{ label: string; cell: (id: T) => string }>;
}) {
  return (
    <HorizontalScroll ariaLabel="属性对照" indicator="scrollbar">
      <table className="w-full text-left text-sm">
        <thead className="text-ink-secondary">
          <tr className="border-ink/15 border-b">
            <th scope="col" className="px-2 py-2">
              属性
            </th>
            {columns.map(({ label }) => (
              <th
                key={label}
                scope="col"
                className="px-2 py-2 text-right font-medium whitespace-nowrap"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-ink/10 divide-y">
          {ids.map((id) => (
            <tr key={id}>
              <th
                scope="row"
                className="px-2 py-2 font-medium whitespace-nowrap"
              >
                {names[id]}
              </th>
              {columns.map(({ label, cell }) => (
                <td
                  key={label}
                  className="px-2 py-2 text-right font-mono whitespace-nowrap tabular-nums"
                >
                  {cell(id)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </HorizontalScroll>
  );
}

function Frequencies({
  values,
  total,
  skillName,
}: {
  values: AdminEnemyFrequency[];
  total: number;
  skillName?: (id: string) => string;
}) {
  return (
    <ul className="divide-ink/10 divide-y text-sm">
      {values.map(({ id, count }) => (
        <li
          key={id}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2"
        >
          <span className="min-w-0 break-words">{skillName?.(id) ?? id}</span>
          <span className="text-ink-secondary font-mono tabular-nums">
            {count}/{total} · {formatPercent.format(count / total)}
          </span>
          <Progress
            aria-label={`${skillName?.(id) ?? id}出现频率`}
            size="thick"
            max={total}
            value={count}
            className="col-span-2 w-full"
          />
        </li>
      ))}
    </ul>
  );
}

function SamplingOverview({
  result,
  skillName,
}: {
  result: Extract<AdminEnemySimulationResult, { kind: 'sampling' }>;
  skillName: (id: string) => string;
}) {
  const columns = [
    {
      label: '理论范围',
      cell: (id: Stat) => range(id, result.bounds.min, result.bounds.max),
    },
    {
      label: '样本范围',
      cell: (id: Stat) => range(id, result.observed.min, result.observed.max),
    },
    {
      label: '样本均值',
      cell: (id: Stat) => formatStat(id, result.observed.mean[id]),
    },
  ];
  const { template, entries } = result;
  const source = entries[0]?.source;
  const rank = source?.kind === 'template' ? source.rank : undefined;
  const loadout = (rank && template.rankLoadouts?.[rank]) || template.loadout;
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section
        className="border-ink/15 min-w-0 rounded-lg border p-4"
        aria-label="面板范围"
      >
        <h4 className="font-heading text-lg">数值范围</h4>
        <p className="text-ink-secondary mt-1 text-xs">
          理论范围覆盖本次等级与可选变体。各属性的极值可能来自不同个体。
        </p>
        <StatTable ids={mainStats} columns={columns} />
        <Disclosure className="border-ink/15 mt-3 border-t pt-3">
          <DisclosureSummary>命中、抗封与修炼属性</DisclosureSummary>
          <StatTable ids={extraStats} columns={columns} />
        </Disclosure>
      </section>
      <section
        className="border-ink/15 min-w-0 space-y-3 rounded-lg border p-4"
        aria-label="技能与变体分布"
      >
        <h4 className="font-heading text-lg">技能与变体分布</h4>
        {result.skillsFrequency.length ? (
          <Frequencies
            values={result.skillsFrequency}
            total={entries.length}
            skillName={skillName}
          />
        ) : (
          <p className="text-ink-secondary text-sm">此模板按普通攻击行动。</p>
        )}
        {result.variantsFrequency.length ? (
          <Frequencies
            values={result.variantsFrequency}
            total={entries.length}
          />
        ) : null}
        <Disclosure className="border-ink/15 border-t pt-3 text-sm">
          <DisclosureSummary>模板技能池与权重</DisclosureSummary>
          <dl className="mt-3 space-y-2">
            <div>
              <dt className="font-semibold">固定技能包</dt>
              <dd className="text-ink-secondary break-all">
                {loadout?.fixed?.join('、') || '无'}
              </dd>
            </div>
            {loadout?.pool ? (
              <div>
                <dt className="font-semibold">
                  候选技能包 · 无放回抽取 {loadout.pool.pick} 项
                </dt>
                <dd className="text-ink-secondary break-all">
                  {loadout.pool.entries
                    .map(({ id, weight }) => `${id}（${weight}）`)
                    .join('、')}
                </dd>
              </div>
            ) : null}
            {template.variants?.length ? (
              <div>
                <dt className="font-semibold">变体权重</dt>
                <dd className="text-ink-secondary break-all">
                  {template.variants
                    .map(({ id, weight }) => `${id}（${weight}）`)
                    .join('、')}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="text-ink-secondary mt-3 text-xs">
            列表中的比例来自本次样本，权重参与抽取。
          </p>
        </Disclosure>
      </section>
    </div>
  );
}

function InvasionOverview({
  result,
  onSelect,
  catalog,
}: {
  result: Extract<AdminEnemySimulationResult, { kind: 'invasion' }>;
  onSelect: (index: number) => void;
  catalog?: AdminEnemySimulatorCatalog;
}) {
  const [view, setView] = useState('panel');
  const ids = view === 'training' ? ENEMY_TRAINING_STATS : mainStats;
  const sample = result.rosterSamples;
  const sk = result.waveScale;
  const templateNames = new Map(
    catalog?.templates.map(({ id, name }) => [id, name]),
  );
  const threatNames = new Map(
    Object.entries(catalog?.invasionActionTagNames ?? {}),
  );
  return (
    <div className="space-y-2">
      {sk && (
        <p className="text-ink-secondary text-sm">
          第 {result.stageFrom} 波起的编队池 ·{' '}
          <span className="font-mono">
            气血 ×{sk.hp.toFixed(2)} · 攻击差额 ×{sk.attack.toFixed(2)} · 速度 ×
            {sk.speed.toFixed(2)} · 双防 ×{sk.defense.toFixed(2)}
          </span>
        </p>
      )}
      <SelectField
        label="对照属性"
        value={view}
        onValueChange={setView}
        containerClassName="max-w-48"
      >
        <SelectOption value="panel">主要面板</SelectOption>
        <SelectOption value="training">四项修炼</SelectOption>
      </SelectField>
      <HorizontalScroll
        ariaLabel="敌阵对照"
        indicator="scrollbar"
        className="border-ink/15 rounded-lg border"
      >
        <table className="w-full text-sm">
          <caption className="border-ink/15 border-b px-4 py-3 text-left">
            {result.realm} · 第 {result.wave} 波 · 整阵气血{' '}
            <span className="font-mono">
              {formatNumber.format(result.totalHp)}
            </span>
          </caption>
          <thead className="text-ink-secondary border-ink/15 border-b text-right">
            <tr>
              <th scope="col" className="px-3 py-2 text-left">
                站位与敌人
              </th>
              {ids.map((id) => (
                <th
                  key={id}
                  scope="col"
                  className="px-3 py-2 whitespace-nowrap"
                >
                  {names[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-ink/10 divide-y text-right">
            {result.entries.map((entry, index) => (
              <tr key={entry.unit.id}>
                <th
                  scope="row"
                  className="px-3 py-2 text-left whitespace-nowrap"
                >
                  <Button type="button" onClick={() => onSelect(index)}>
                    <span className="text-ink-secondary font-mono">
                      {index + 1}
                    </span>{' '}
                    {entry.unit.name}
                  </Button>
                  {entry.source.kind === 'template' && entry.source.rank ? (
                    <span className="text-ink-secondary ml-2 text-xs">
                      {catalog?.ranks[entry.source.rank]?.name ??
                        entry.source.rank}
                    </span>
                  ) : null}
                </th>
                {ids.map((id) => (
                  <td key={id} className="px-3 py-2 font-mono tabular-nums">
                    {formatStat(id, entry.unit.attrs[id])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </HorizontalScroll>
      <Disclosure className="border-ink/15 border-t pt-2">
        <DisclosureSummary>敌阵抽样分布</DisclosureSummary>
        <p className="text-ink-secondary mt-2 text-sm">
          {sample.count} 个样本 · {sample.distinct} 种编队 · 整阵气血{' '}
          <span className="font-mono">
            {formatNumber.format(sample.hpMin)}–
            {formatNumber.format(sample.hpMax)}
          </span>
          {' · '}编队约束跳过候选 {sample.rejected} 次
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h4 className="text-sm">模板占比</h4>
            <Frequencies
              values={sample.templates}
              total={sample.count * result.entries.length}
              skillName={(id) => templateNames.get(id) ?? id}
            />
          </div>
          <div>
            <h4 className="text-sm">含该威胁的阵容</h4>
            {sample.threats.length ? (
              <Frequencies
                values={sample.threats}
                total={sample.count}
                skillName={(id) => threatNames.get(id) ?? id}
              />
            ) : (
              <p className="text-ink-secondary mt-2 text-sm">
                本批样本无已登记威胁。
              </p>
            )}
          </div>
        </div>
      </Disclosure>
    </div>
  );
}

function actionConditions(action: Action, statusName: (id: string) => string) {
  const { target, round } = action;
  const targetSide = { self: '自身', ally: '盟友', enemy: '敌方' } as const;
  const targetOrder = {
    slot: '按站位',
    rotate: '轮换选取',
    'lowest-hp': '气血比例最低优先',
    'highest-attack': '攻击最高优先',
    'highest-speed': '速度最高优先',
    'highest-mp': '当前法力最高优先',
  } as const;
  const kinds = { player: '人物', pet: '灵兽', npc: 'NPC' } as const;
  return [
    `${targetSide[target.side]}${target.binding ? `绑定 ${target.binding}` : ''}`,
    target.order && targetOrder[target.order],
    target.excludeSelf && '排除自身',
    action.fromRound && `第 ${action.fromRound} 回合起`,
    target.preferKind &&
      (target.onlyPreferredWhenPresent
        ? `有${kinds[target.preferKind]}时仅选该类`
        : `${kinds[target.preferKind]}优先`),
    target.count === 'skill'
      ? '按技能可选人数'
      : target.count && target.count > 1 && `最多 ${target.count} 个目标`,
    target.min && target.min > 1 && `至少 ${target.min} 个目标`,
    target.hpAtMost !== undefined &&
      `目标气血 ≤ ${formatPercent.format(target.hpAtMost)}`,
    target.anyStatus?.length &&
      `目标具备其一：${target.anyStatus.map(statusName).join('、')}`,
    target.withoutStatus && `目标无 ${statusName(target.withoutStatus)}`,
    action.selfHpAtMost !== undefined &&
      `自身气血 ≤ ${formatPercent.format(action.selfHpAtMost)}`,
    action.selfHas && `自身有 ${statusName(action.selfHas)}`,
    action.selfLacks && `自身无 ${statusName(action.selfLacks)}`,
    round &&
      `${round.includeSlot ? '（回合＋站位）' : '回合'} % ${round.every} ${round.except ? '≠' : '='} ${round.offset}`,
    action.maxUses && `每战最多 ${action.maxUses} 次`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const effectLabels: Partial<Record<Skill['effects'][number]['type'], string>> =
  {
    heal: '治疗',
    restoreHp: '恢复气血',
    restoreMp: '恢复法力',
    damageMp: '削减法力',
    applyStatus: '施加状态',
    applyBarrier: '施加护盾',
    revive: '复活',
  };

function SkillCard({ skill, passive }: { skill: Skill; passive: boolean }) {
  const effects = [
    ...new Set(
      [
        ...skill.effects,
        ...(skill.hooks ?? []).flatMap(({ effects: triggered }) => triggered),
      ].flatMap((effect) => {
        if (effect.type === 'changeStatuses') {
          const { change } = effect;
          if (change?.operation === 'transfer') return ['转移状态'];
          if (change?.operation === 'copy') return ['复制状态'];
          return [change?.reason === 'consumed' ? '移除状态' : '驱散'];
        }
        const label =
          effect.type === 'strike'
            ? { physical: '物理伤害', spell: '法术伤害', fixed: '固定伤害' }[
                effect.kind
              ]
            : effectLabels[effect.type];
        return label ? [label] : [];
      }),
    ),
  ];
  return (
    <Disclosure className="border-ink/15 border px-3 py-2">
      <DisclosureSummary>
        {skill.name}
        <span className="text-ink-secondary ml-2 text-xs">
          {passive ? '被动' : '主动'}
          {skill.cooldownRounds ? ` · 冷却 ${skill.cooldownRounds} 回合` : ''}
          {skill.sealBase === undefined ? '' : ` · 基础封印 ${skill.sealBase}%`}
          {effects.length ? ` · ${effects.join('、')}` : ''}
        </span>
      </DisclosureSummary>
      {skill.description ? (
        <p className="text-ink-secondary mt-2 text-xs">
          {combatDescriptionText(skill.description)}
        </p>
      ) : null}
      <pre className="bg-paper-2 mt-2 max-h-64 overflow-auto p-2 font-mono text-xs">
        {JSON.stringify(skill, null, 2)}
      </pre>
    </Disclosure>
  );
}

function ExampleDetails({
  entry,
  skills,
  statuses,
  statTraits,
  rankName,
}: {
  entry: AdminEnemyExample;
  skills: Skill[];
  statuses: Status[];
  statTraits: AdminEnemySimulationResult['statTraits'];
  rankName?: string;
}) {
  const detail = entry.statsTrace;
  const training = detail?.training;
  const skillById = new Map(skills.map((skill) => [skill.id, skill]));
  const statusById = new Map(statuses.map((status) => [status.id, status]));
  const skillName = (id: string) => skillById.get(id)?.name ?? id;
  const statusName = (id: string) => statusById.get(id)?.name ?? id;
  const active = new Set(entry.unit.skills);
  const passive = new Set(entry.unit.passives);
  const unitSkills = skills.filter(
    ({ id }) => active.has(id) || passive.has(id),
  );
  const attrs = entry.unit.attrs;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <GameIcon value={entry.appearance.icon} className="size-12" />
        <div className="min-w-0">
          <div className="font-heading text-lg">
            {entry.unit.name}{' '}
            <span className="text-ink-secondary font-mono text-sm">
              {entry.unit.level} 级
            </span>
          </div>
          <div className="text-ink-secondary font-mono text-xs break-all">
            {rankName ? `${rankName} · ` : ''}
            {entry.source.id}
            {entry.source.kind === 'template' && entry.source.variantId
              ? ` · ${entry.source.variantId}`
              : ''}
          </div>
        </div>
      </div>
      {entry.source.kind === 'template' && entry.source.traits?.length ? (
        <dl
          className="text-ink-secondary flex flex-wrap gap-x-4 gap-y-1 text-sm"
          aria-label="面板特色"
        >
          {entry.source.traits.map((id) => {
            const trait = statTraits[id];
            return trait ? (
              <div key={id} className="flex items-baseline gap-1.5">
                <dt className="text-ink font-semibold">{trait.name}</dt>
                <dd className="font-mono">
                  {Object.entries(trait.scale)
                    .map(
                      ([key, factor]) =>
                        `${scaleNames[key] ?? key} × ${formatNumber.format(factor)}`,
                    )
                    .join(' · ')}
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      ) : null}
      <StatTable
        ids={mainStats}
        columns={[
          { label: '最终面板', cell: (id) => formatStat(id, attrs[id]) },
        ]}
      />
      {training ? (
        <section
          className="border-ink/15 space-y-2 border-t pt-3"
          aria-label="修炼等级"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h5 className="text-sm font-semibold">
              修炼等级 · {training.name}
            </h5>
            <p className="text-ink-secondary text-sm">
              曲线 <span className="font-mono">{training.curve}</span>
              {' · 档位 × '}
              <span className="font-mono">
                {formatNumber.format(training.rankScale)}
              </span>
              {' · 生成上限 '}
              <span className="font-mono">{training.cap}</span>
              {training.offset ? (
                <>
                  {' · 共同浮动 '}
                  <span className="font-mono">
                    {training.offset > 0 ? '+' : ''}
                    {training.offset}
                  </span>
                </>
              ) : null}
            </p>
          </div>
          <StatTable
            ids={ENEMY_TRAINING_STATS}
            columns={[
              {
                label: '曲线基准',
                cell: () => formatNumber.format(training.baseline),
              },
              {
                label: '档位后',
                cell: (id) => formatStat(id, detail?.grown[id]),
              },
              {
                label: '单项倍率',
                cell: (id) =>
                  `× ${formatNumber.format(training.multipliers[id] ?? 1)}`,
              },
              { label: '最终等级', cell: (id) => formatStat(id, attrs[id]) },
            ]}
          />
        </section>
      ) : null}
      <Disclosure className="border-ink/15 border-t py-2">
        <DisclosureSummary>完整面板与计算明细</DisclosureSummary>
        <StatTable
          ids={allStats}
          columns={[
            ...(detail
              ? [
                  {
                    label: '参考',
                    cell: (id: Stat) =>
                      formatStat(
                        id,
                        detail.reference[id as keyof typeof detail.reference],
                      ),
                  },
                  {
                    label: '成长后',
                    cell: (id: Stat) =>
                      formatStat(
                        id,
                        detail.grown[id as keyof typeof detail.grown],
                      ),
                  },
                  {
                    label: '倍率后',
                    cell: (id: Stat) =>
                      formatStat(
                        id,
                        detail.scaled[id as keyof typeof detail.scaled],
                      ),
                  },
                  {
                    label: '抽样后',
                    cell: (id: Stat) =>
                      formatStat(
                        id,
                        detail.sampled[id as keyof typeof detail.sampled],
                      ),
                  },
                  {
                    label: '锁值',
                    cell: (id: Stat) =>
                      formatStat(
                        id,
                        detail.locked[id as keyof typeof detail.locked],
                      ),
                  },
                ]
              : []),
            { label: '入场', cell: (id) => formatStat(id, attrs[id]) },
          ]}
        />
      </Disclosure>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-2" aria-label="样本技能">
          <h4 className="font-heading text-base">
            实际技能（{unitSkills.length}）
          </h4>
          {unitSkills.map((skill) => (
            <SkillCard
              key={skill.id}
              skill={skill}
              passive={passive.has(skill.id)}
            />
          ))}
          {!unitSkills.length ? (
            <p className="text-ink-secondary text-sm">此样本使用普通攻击。</p>
          ) : null}
        </section>
        <section className="min-w-0" aria-label="行动方案">
          <h4 className="font-heading mb-2 text-base">出手规则</h4>
          <ol className="divide-ink/10 divide-y">
            {entry.plan.actions.map((action, index) => (
              <li className="py-2" key={index}>
                <div className="flex items-start justify-between gap-2 text-sm">
                  <span className="font-semibold">
                    {action.skill
                      ? skillName(action.skill)
                      : action.defend
                        ? '防御'
                        : '普攻'}
                  </span>
                  <span className="text-ink-secondary shrink-0 font-mono text-xs">
                    优先级 {action.priority}
                  </span>
                </div>
                <p className="text-ink-secondary mt-1 text-xs break-words">
                  {actionConditions(action, statusName)}
                </p>
              </li>
            ))}
          </ol>
          <p className="text-ink-secondary mt-2 text-xs">
            从高优先级依次检查条件和可用目标，最终回退到普攻或防御。
          </p>
        </section>
      </div>
    </div>
  );
}

export function EnemySimulationResults({
  result,
  catalog,
}: {
  result: AdminEnemySimulationResult;
  catalog?: AdminEnemySimulatorCatalog;
}) {
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState('overview');
  const selected = result.entries[index] ?? result.entries[0];
  const skillLabels = new Map(result.skills.map(({ id, name }) => [id, name]));

  return (
    <section className="space-y-4" aria-label="模拟结果">
      <header className="border-ink/15 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b pb-2">
        <h3 className="text-lg font-semibold">
          {result.kind === 'sampling'
            ? `${result.template.name} · ${result.entries.length} 个样本`
            : '古魔敌阵 · 8 个单位'}
        </h3>
        <p className="text-ink-secondary font-mono text-xs">
          种子 {result.seed} · {result.revision}
        </p>
      </header>
      <Tabs.Root value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabStrip
          label="上次模拟结果"
          options={[
            {
              value: 'overview',
              label: result.kind === 'sampling' ? '抽样概览' : '敌阵对照',
            },
            { value: 'example', label: '实例详情' },
            ...((result.skills.length && result.kind === 'sampling') ||
            result.statuses.length
              ? [{ value: 'definitions', label: '技能与状态' }]
              : []),
          ]}
        />
        <Tabs.Panel value="overview" className="pt-4" keepMounted>
          {result.kind === 'sampling' ? (
            <SamplingOverview
              result={result}
              skillName={(id) => skillLabels.get(id) ?? id}
            />
          ) : (
            <InvasionOverview
              result={result}
              onSelect={(i) => {
                setIndex(i);
                setTab('example');
              }}
              catalog={catalog}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel
          value="example"
          className="space-y-4 pt-4"
          aria-label="实例详情"
        >
          <div className="grid items-center gap-3 sm:grid-cols-2">
            <h4 className="font-heading text-lg">实例详情</h4>
            <SelectField
              label={result.kind === 'sampling' ? '查看样本' : '查看站位'}
              value={String(index)}
              onValueChange={(value) => setIndex(Number(value))}
            >
              {result.entries.map((entry, i) => (
                <SelectOption value={i} key={entry.unit.id}>
                  {i + 1} · {entry.unit.name} · {entry.unit.level} 级
                  {entry.source.kind === 'template' && entry.source.variantId
                    ? ` · ${entry.source.variantId}`
                    : ''}
                </SelectOption>
              ))}
            </SelectField>
          </div>
          <ExampleDetails
            entry={selected}
            skills={result.skills}
            statuses={result.statuses}
            statTraits={result.statTraits}
            rankName={
              selected.source.kind === 'template' && selected.source.rank
                ? (catalog?.ranks[selected.source.rank]?.name ??
                  selected.source.rank)
                : undefined
            }
          />
        </Tabs.Panel>
        <Tabs.Panel value="definitions" className="space-y-3 pt-4">
          {result.kind === 'sampling' && result.skills.length ? (
            <Disclosure className="border-ink/15 border-t pt-3">
              <DisclosureSummary>
                模板可用的技能定义（{result.skills.length}）
              </DisclosureSummary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {result.skills.map((skill) => (
                  <SkillCard
                    key={skill.id}
                    skill={skill}
                    passive={skill.tags.includes('passive')}
                  />
                ))}
              </div>
            </Disclosure>
          ) : null}
          {result.statuses.length ? (
            <Disclosure className="border-ink/15 border-t pt-3">
              <DisclosureSummary>
                状态与效果定义（{result.statuses.length}）
              </DisclosureSummary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {result.statuses.map((status) => (
                  <Disclosure
                    key={status.id}
                    className="border-ink/15 min-w-0 border px-3 py-2 text-sm"
                  >
                    <DisclosureSummary>{status.name}</DisclosureSummary>
                    {status.description ? (
                      <p className="text-ink-secondary mt-1 text-xs">
                        {combatDescriptionText(status.description)}
                      </p>
                    ) : null}
                    <pre className="bg-paper-2 mt-2 max-h-64 overflow-auto p-2 font-mono text-xs">
                      {JSON.stringify(status, null, 2)}
                    </pre>
                  </Disclosure>
                ))}
              </div>
            </Disclosure>
          ) : null}
        </Tabs.Panel>
      </Tabs.Root>{' '}
    </section>
  );
}
