import { Notice } from '@app/components/design-system/notice';
import { Disclosure, DisclosureSummary } from '@app/components/design-system/disclosure';
import { Button } from '@app/components/design-system/button';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { InputField, TextareaField } from '@app/components/design-system/input';


import { apiFetch } from '@app/lib/api/fetch';
import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import {
  ADMIN_ENEMY_JSON_LIMIT,
  ADMIN_ENEMY_SAMPLE_LIMIT,
  type AdminEnemySimulationInput,
  type AdminEnemySimulationResult,
  type AdminEnemySimulatorCatalog,
} from '@daoyou/contracts/admin/enemy-simulator';
import { useEffect, useState, type FormEvent } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';
import { EnemySimulationResults } from './results';

const apiPath = '/api/admin/enemy-simulator';
type Mode = AdminEnemySimulationInput['kind'];
type Sampling = Extract<AdminEnemySimulationInput, { kind: 'template' }>;

const draftExample = JSON.stringify(
  {
    id: 'rockback-lizard',
    name: '岩甲蜥',
    portrait: 'icon:portrait-yaoguai',
    trainingProfile: 'elite',
    stats: {
      referenceLevel: 30,
      base: {
        maxHp: 920,
        maxMp: 120,
        physicalAtk: 300,
        physicalDef: 210,
        magicDef: 180,
        speed: 105,
      },
      growth: { maxHp: 35, physicalAtk: 5 },
    },
    loadout: {
      fixed: ['claw'],
      pool: {
        pick: 1,
        entries: [
          { id: 'armor-break', weight: 3 },
          { id: 'slow-strike', weight: 1 },
        ],
      },
    },
    variance: { maxHp: 0.06 },
    variants: [
      { id: 'armored', weight: 3, traits: ['physical-resistant'] },
      { id: 'spell-resistant', weight: 1, traits: ['spell-resistant'] },
    ],
  },
  null,
  2,
);

async function requestData<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(apiPath + path, {
    cache: 'no-store',
    ...init,
  });
  const body = (await response.json()) as {
    data?: T;
    error?: string;
    message?: string;
  };
  if (!response.ok || body.data === undefined) {
    throw new Error(
      body.error ?? body.message ?? `模拟请求失败（${response.status}）`,
    );
  }
  return body.data;
}

function overrides(text: string): Pick<Sampling, 'scale' | 'set'> {
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('属性覆盖必须是有效的 JSON');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    Object.keys(parsed).some((key) => key !== 'scale' && key !== 'set')
  ) {
    throw new Error('属性覆盖只接受 scale 和 set 两个字段');
  }
  // The endpoint validates each attribute, unit and range.
  return parsed as Pick<Sampling, 'scale' | 'set'>;
}

export default function EnemySimulatorRoute() {
  const [catalog, setCatalog] = useState<AdminEnemySimulatorCatalog>();
  const [catalogError, setCatalogError] = useState('');
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState<Mode>('template');
  const [templateId, setTemplateId] = useState('');
  const [minLevel, setMinLevel] = useState('');
  const [maxLevel, setMaxLevel] = useState('');
  const [samples, setSamples] = useState('24');
  const [seed, setSeed] = useState('2026');
  const [variantId, setVariantId] = useState('');
  const [rank, setRank] = useState('');
  const [trainingProfile, setTrainingProfile] = useState('');
  const [attributeOverrides, setAttributeOverrides] = useState('');
  const [templateJson, setTemplateJson] = useState(draftExample);
  const [realm, setRealm] = useState<RealmType>('金丹');
  const [wave, setWave] = useState('6');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AdminEnemySimulationResult>();

  useEffect(() => {
    const controller = new AbortController();
    void requestData<AdminEnemySimulatorCatalog>('', {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setCatalog(data);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setCatalogError(
            cause instanceof Error ? cause.message : '无法加载模板目录',
          );
        }
      });
    return () => controller.abort();
  }, [reload]);

  const template =
    catalog?.templates.find(({ id }) => id === templateId) ??
    catalog?.templates[0];
  const startLevel =
    minLevel ||
    String(mode === 'template' ? (template?.stats.referenceLevel ?? 30) : 30);

  function changeMode(next: Mode) {
    setMode(next);
    setError('');
    setVariantId('');
    setRank('');
    setTrainingProfile('');
    setMinLevel('');
    setMaxLevel('');
    setResult(undefined);
  }

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!catalog || pending) return;
    setError('');
    setPending(true);
    try {
      const input: AdminEnemySimulationInput =
        mode === 'invasion'
          ? {
              kind: mode,
              realm,
              wave: Number(wave),
              seed: Number(seed),
              samples: Number(samples),
            }
          : {
              ...(mode === 'template'
                ? { kind: mode, templateId: template?.id ?? '' }
                : { kind: mode, templateJson }),
              seed: Number(seed),
              minLevel: Number(startLevel),
              maxLevel: Number(maxLevel || startLevel),
              samples: Number(samples),
              variantId: variantId.trim() || undefined,
              rank: rank || undefined,
              trainingProfile: trainingProfile || undefined,
              ...overrides(attributeOverrides),
            };
      setResult(
        await requestData<AdminEnemySimulationResult>('/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '敌人生成失败');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-6">
      <AdminPageHeader
        title="敌人生成模拟器"
        description="检查模板的面板上下界、技能池和行动优先级，或查看指定境界与波次的古魔敌阵。"
      />
      {catalogError ? (
        <div role="alert">
          <Notice tone="danger">{catalogError}</Notice>
          <Button
            onClick={() => {
              setCatalogError('');
              setReload((value) => value + 1);
            }}
          >
            重试加载
          </Button>
        </div>
      ) : catalog ? (
        <form
          onSubmit={(event) => void run(event)}
          className="border-ink/15 bg-paper-2 space-y-4 border p-4 sm:p-5"
        >
          <fieldset disabled={pending} className="min-w-0 space-y-4">
            <legend className="font-heading mb-3 text-lg">生成条件</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <SelectField
                label="模拟方式"
                value={mode}
                onValueChange={(value) => changeMode(value as Mode)}
              >
                <SelectOption value="template">已登记模板</SelectOption>
                <SelectOption value="custom">自定义模板 JSON</SelectOption>
                <SelectOption value="invasion">古魔敌阵</SelectOption>
              </SelectField>
              {mode === 'template' ? (
                <SelectField
                  label="怪物模板"
                  value={template?.id ?? ''}
                  onValueChange={(value) => {
                    setTemplateId(value);
                    setMinLevel('');
                    setMaxLevel('');
                    setVariantId('');
                  }}
                >
                  {catalog.templates.map((entry) => (
                    <SelectOption key={entry.id} value={entry.id}>
                      {entry.name} · {entry.id}
                    </SelectOption>
                  ))}
                </SelectField>
              ) : null}
              <InputField
                label="随机种子"
                value={seed}
                onValueChange={setSeed}
                type="number"
                required
                min={0}
                max={0xffffffff}
                step={1}
              />
              {mode === 'invasion' ? (
                <>
                  <SelectField
                    label="挑战境界"
                    value={realm}
                    onValueChange={(value) => setRealm(value as RealmType)}
                  >
                    {REALM_VALUES.map((value) => (
                      <SelectOption key={value} value={value}>
                        {value}
                      </SelectOption>
                    ))}
                  </SelectField>
                  <InputField
                    label="波次"
                    value={wave}
                    onValueChange={setWave}
                    type="number"
                    required
                    min={1}
                    step={1}
                  />
                  <InputField
                    label="敌阵样本数"
                    value={samples}
                    onValueChange={setSamples}
                    type="number"
                    required
                    min={1}
                    max={ADMIN_ENEMY_SAMPLE_LIMIT}
                    step={1}
                  />
                </>
              ) : (
                <>
                  <InputField
                    label="最低等级"
                    value={startLevel}
                    onValueChange={setMinLevel}
                    type="number"
                    required
                    min={0}
                    max={180}
                    step={1}
                  />
                  <InputField
                    label="最高等级"
                    value={maxLevel}
                    placeholder={startLevel}
                    onValueChange={setMaxLevel}
                    type="number"
                    min={Number(startLevel)}
                    max={180}
                    step={1}
                  />
                  <InputField
                    label="样本数"
                    value={samples}
                    onValueChange={setSamples}
                    type="number"
                    required
                    min={1}
                    max={ADMIN_ENEMY_SAMPLE_LIMIT}
                    step={1}
                  />
                  <SelectField
                    label="敌人身份"
                    value={rank}
                    onValueChange={(value) => {
                      setRank(value);
                      setVariantId('');
                    }}
                  >
                    <SelectOption value="">模板基础强度</SelectOption>
                    {Object.entries(catalog.ranks).map(([id, profile]) => (
                      <SelectOption key={id} value={id}>
                        {profile.name}
                      </SelectOption>
                    ))}
                  </SelectField>
                  <SelectField
                    label="修炼档位"
                    value={trainingProfile}
                    onValueChange={setTrainingProfile}
                  >
                    <SelectOption value="">按身份或模板配置</SelectOption>
                    {Object.entries(catalog.trainingProfiles).map(
                      ([id, profile]) => (
                        <SelectOption key={id} value={id}>
                          {profile.name} · {id}
                        </SelectOption>
                      ),
                    )}
                  </SelectField>
                </>
              )}
            </div>
            {mode === 'custom' ? (
              <TextareaField
                label="模板 JSON"
                hint="可直接修改示例。技能包 ID 可在下方目录中查阅。"
                className="font-mono text-sm"
                value={templateJson}
                onChange={(event) => setTemplateJson(event.currentTarget.value)}

                rows={12}
                maxLength={ADMIN_ENEMY_JSON_LIMIT}
                required
                spellCheck={false}
              />
            ) : null}
            {mode !== 'invasion' ? (
              <Disclosure className="border-ink/15 border-t pt-3">
                <DisclosureSummary className="cursor-pointer text-sm font-semibold">
                  锁定变体与属性覆盖
                </DisclosureSummary>
                <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  {mode === 'template' ? (
                    <SelectField
                      label="锁定变体"
                      value={variantId}
                      onValueChange={setVariantId}
                    >
                      <SelectOption value="">按模板权重抽取</SelectOption>
                      {template?.variants
                        ?.filter(
                          (entry) => !entry.ranks || entry.ranks.includes(rank),
                        )
                        .map((entry) => (
                          <SelectOption key={entry.id} value={entry.id}>
                            {entry.id} · 权重 {entry.weight}
                          </SelectOption>
                        ))}
                    </SelectField>
                  ) : (
                    <InputField
                      label="锁定变体 ID"
                      value={variantId}
                      onValueChange={setVariantId}
                      placeholder="可留空"
                    />
                  )}
                  <TextareaField
                    label="属性覆盖 JSON"
                    value={attributeOverrides}
                    onChange={(event) =>
                      setAttributeOverrides(event.currentTarget.value)
                    }

                    rows={2}
                    className="font-mono text-sm"
                    maxLength={4096}
                    spellCheck={false}
                    placeholder={'{"scale":{"maxHp":1.2},"set":{"speed":100}}'}
                  />
                </div>
              </Disclosure>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary">
                {pending ? '生成中…' : '运行模拟'}
              </Button>
              <Button
                type="button"
                onClick={() =>
                  setSeed(String(crypto.getRandomValues(new Uint32Array(1))[0]))
                }
              >
                换种子
              </Button>
              {mode === 'template' && template ? (
                <Button
                  type="button"
                  onClick={() => {
                    changeMode('custom');
                    setTemplateJson(JSON.stringify(template, null, 2));
                  }}
                >
                  用此模板起草
                </Button>
              ) : null}
            </div>
          </fieldset>
          {error ? (
            <div
              className="text-crimson text-sm break-all whitespace-pre-wrap"
              role="alert"
            >
              {error}
            </div>
          ) : null}
        </form>
      ) : (
        <Notice>正在加载模板目录…</Notice>
      )}
      {result ? (
        <EnemySimulationResults
          key={
            JSON.stringify(result.entries[0]?.source) + result.entries.length
          }
          result={result}
          catalog={catalog}
        />
      ) : null}
      {catalog && Object.keys(catalog.statTraits).length ? (
        <Disclosure className="border-ink/15 border-t py-3">
          <DisclosureSummary className="cursor-pointer text-sm font-semibold">
            已登记面板特色
          </DisclosureSummary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {Object.entries(catalog.statTraits).map(([id, trait]) => (
              <div className="min-w-0" key={id}>
                <dt>
                  {trait.name}{' '}
                  <span className="text-ink-secondary font-mono text-xs">
                    {id}
                  </span>
                </dt>
                <dd className="text-ink-secondary font-mono break-all">
                  {Object.entries(trait.scale)
                    .map(([key, factor]) => `${key} × ${factor}`)
                    .join(' · ')}
                </dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
      {catalog ? (
        <Disclosure className="border-ink/15 border-t py-3">
          <DisclosureSummary className="cursor-pointer text-sm font-semibold">
            已登记技能包（{catalog.kits.length}）
          </DisclosureSummary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {catalog.kits.map((kit) => (
              <div className="min-w-0" key={kit.id}>
                <dt className="font-mono break-all">{kit.id}</dt>
                <dd className="text-ink-secondary break-all">
                  {[
                    ...new Set([
                      ...(kit.actions ?? []).flatMap(({ skill }) =>
                        skill ? [skill] : [],
                      ),
                      ...(kit.passives ?? []),
                    ]),
                  ].join('、') || '普攻决策'}
                </dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
    </section>
  );
}
