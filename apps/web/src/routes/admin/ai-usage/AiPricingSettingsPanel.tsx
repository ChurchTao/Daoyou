import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Form } from '@app/components/design-system/form';
import { InputField } from '@app/components/design-system/input';
import { AdminUnsavedChanges } from '../_components/AdminUnsavedChanges';

import { apiFetch } from '@app/lib/api/fetch';
import type {
  AdminAiPricingResponse,
  AiPricingSettings,
} from '@daoyou/contracts/admin/ai-pricing';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

type PricingDraft = {
  id: string;
  provider: string;
  modelId: string;
  currency: string;
  input: string;
  output: string;
  cachedInput: string;
};
type PricingModel = AiPricingSettings['models'][number];

function draftModel(model: PricingModel): PricingDraft {
  return {
    ...model,
    id: crypto.randomUUID(),
    input: String(model.input),
    output: String(model.output),
    cachedInput:
      model.cachedInput === undefined ? '' : String(model.cachedInput),
  };
}

function parsePrice(value: string, label: string): number {
  const text = value.trim();
  if (!text) throw new Error(`请填写${label}，免费请明确填 0。`);
  const amount = Number(text);
  if (
    !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 1_000_000
  ) {
    throw new Error(`${label}必须为 0 到 1,000,000 之间的有效数字。`);
  }
  return amount;
}

function parseDrafts(drafts: PricingDraft[]): AiPricingSettings {
  if (drafts.length > 200) throw new Error('最多保存 200 条模型价格规则。');
  const models: PricingModel[] = [];
  const seen = new Set<string>();
  for (const [index, draft] of drafts.entries()) {
    const prefix = `第 ${index + 1} 条规则：`;
    const provider = draft.provider.trim();
    const modelId = draft.modelId.trim();
    const currency = draft.currency.trim();
    if (!provider || !modelId)
      throw new Error(`${prefix}请填写供应商和精确模型 ID。`);
    if (provider.length > 120 || modelId.length > 240)
      throw new Error(`${prefix}供应商最多 120 字符，模型 ID 最多 240 字符。`);
    if (!/^[A-Z]{3}$/.test(currency))
      throw new Error(`${prefix}币种须为 3 位大写字母，如 CNY。`);
    const key = JSON.stringify([provider, modelId]);
    if (seen.has(key))
      throw new Error(`${prefix}供应商与模型 ID 的组合重复，请合并规则。`);
    seen.add(key);
    models.push({
      provider,
      modelId,
      currency,
      input: parsePrice(draft.input, `${prefix}输入价`),
      output: parsePrice(draft.output, `${prefix}输出价`),
      ...(draft.cachedInput.trim()
        ? { cachedInput: parsePrice(draft.cachedInput, `${prefix}缓存输入价`) }
        : {}),
    });
  }
  return { models };
}

async function requestPricing(
  signal: AbortSignal,
  settings?: AiPricingSettings,
): Promise<AdminAiPricingResponse> {
  const response = await apiFetch('/api/admin/ai-pricing', {
    signal,
    cache: 'no-store',
    ...(settings
      ? {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings),
        }
      : {}),
  });
  const payload = (await response.json()) as AdminAiPricingResponse & {
    error?: string;
    message?: string;
  };
  if (
    !response.ok ||
    !Array.isArray(payload.settings?.models) ||
    !payload.defaults
  )
    throw new Error(
      payload.error ?? payload.message ?? '模型价格规则请求失败，请稍后重试。',
    );
  return payload;
}

export function AiPricingSettingsPanel() {
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [original, setOriginal] = useState<PricingDraft[]>([]);
  const [saved, setSaved] = useState<AdminAiPricingResponse | null>(null);
  const [drafts, setDrafts] = useState<PricingDraft[]>([]);
  const [pending, setPending] = useState<'load' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = useRef<AbortController | null>(null);
  const dirty = JSON.stringify(drafts) !== JSON.stringify(original);
  const providerListId = useId();

  useEffect(() => () => request.current?.abort(), []);

  const updateDraft = (id: string, patch: Partial<PricingDraft>) => {
    setDrafts((previous) =>
      previous.map((draft) =>
        draft.id === id ? { ...draft, ...patch } : draft,
      ),
    );
    setNotice('');
  };

  const send = async (settings?: AiPricingSettings) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(settings ? 'save' : 'load');
    setError('');
    setNotice('');
    try {
      const data = await requestPricing(controller.signal, settings);
      if (controller.signal.aborted) return;
      setSaved(data);
      const next = data.settings.models.map(draftModel);
      setDrafts(next);
      setOriginal(next);
      if (settings)
        setNotice('已保存。请重启 API 后生效，历史用量与费用不会重算。');
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : '模型价格规则请求失败。',
        );
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    try {
      const settings = parseDrafts(drafts);
      void send(settings);
    } catch (cause) {
      setNotice('');
      setError(cause instanceof Error ? cause.message : '请检查价格规则。');
    }
  };

  return (
    <Drawer.Root
      open={open}
      busy={pending === 'save'}
      onOpenChange={(next) => {
        if (!next && dirty) {
          setDiscard(true);
          return;
        }
        setOpen(next);
        if (next && !pending) {
          setSaved(null);
          void send();
        }
      }}
    >
      <Drawer.Trigger render={<Button variant="secondary" />}>
        模型价格规则
      </Drawer.Trigger>
      <Drawer.Surface title="模型价格规则" size="xl">
        <div className="space-y-4">
          <AdminUnsavedChanges
            dirty={dirty}
            busy={pending === 'save'}
            cancelReturn={() => setDiscard(false)}
            onReturn={
              discard
                ? () => {
                    setDrafts(original);
                    setDiscard(false);
                    setOpen(false);
                  }
                : undefined
            }
          />
          <p className="text-ink-secondary text-sm leading-6">
            按供应商实际名称与精确模型 ID 匹配，价格单位为每百万 tokens。
            未配置的模型默认按人民币输入 <span className="font-mono">1</span>
            、输出 <span className="font-mono">2</span>{' '}
            估算；缓存输入未填时按普通输入价计算。 保存后须重启
            API，历史用量与费用不会重算。
          </p>
          {error ? (
            <p role="alert" className="text-crimson text-sm leading-6">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="text-ink text-sm leading-6">
              {notice}
            </p>
          ) : null}
          <Form onSubmit={save} noValidate aria-busy={Boolean(pending)}>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <Button
                onClick={() => void send()}
                disabled={dirty || pending === 'save'}
                loading={pending === 'load'}
                loadingLabel="加载中……"
              >
                {saved ? '重新加载' : '加载价格规则'}
              </Button>
              {saved ? (
                <>
                  <Button
                    disabled={Boolean(pending) || drafts.length >= 200}
                    onClick={() => {
                      setDrafts((previous) => [
                        ...previous,
                        draftModel({
                          provider: '',
                          modelId: '',
                          ...saved.defaults,
                        }),
                      ]);
                      setNotice('');
                    }}
                  >
                    添加规则
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!dirty || pending === 'load'}
                    loading={pending === 'save'}
                    loadingLabel="保存中……"
                  >
                    保存全部规则
                  </Button>
                </>
              ) : null}
            </div>
            {saved ? (
              drafts.length ? (
                <div className="divide-ink/15 divide-y">
                  {drafts.map((draft, index) => (
                    <div
                      key={draft.id}
                      className="grid grid-cols-2 items-end gap-3 py-4 sm:grid-cols-4"
                    >
                      <InputField
                        label="供应商实际名称"
                        containerClassName="col-span-2"
                        aria-label={`第 ${index + 1} 条供应商实际名称`}
                        value={draft.provider}
                        onValueChange={(provider) =>
                          updateDraft(draft.id, { provider })
                        }
                        placeholder="alibaba.chat"
                        list={providerListId}
                        maxLength={120}
                        disabled={Boolean(pending)}
                        required
                      />

                      <InputField
                        label="精确模型 ID"
                        containerClassName="col-span-2"
                        aria-label={`第 ${index + 1} 条精确模型 ID`}
                        value={draft.modelId}
                        onValueChange={(modelId) =>
                          updateDraft(draft.id, { modelId })
                        }
                        placeholder="qwen3.7-flash"
                        maxLength={240}
                        disabled={Boolean(pending)}
                        required
                      />

                      <InputField
                        label="币种"
                        containerClassName=""
                        aria-label={`第 ${index + 1} 条币种`}
                        value={draft.currency}
                        onValueChange={(currency) =>
                          updateDraft(draft.id, {
                            currency: currency.toUpperCase(),
                          })
                        }
                        maxLength={3}
                        placeholder="CNY"
                        disabled={Boolean(pending)}
                        required
                      />

                      {(['input', 'output', 'cachedInput'] as const).map(
                        (field) => (
                          <InputField
                            key={field}
                            label={
                              field === 'input'
                                ? '输入价'
                                : field === 'output'
                                  ? '输出价'
                                  : '缓存输入价'
                            }
                            aria-label={`第 ${index + 1} 条${field === 'input' ? '输入价' : field === 'output' ? '输出价' : '缓存输入价'}`}
                            value={draft[field]}
                            onValueChange={(value) =>
                              updateDraft(draft.id, { [field]: value })
                            }
                            inputMode="decimal"
                            placeholder={
                              field === 'cachedInput' ? '按输入价' : undefined
                            }
                            disabled={Boolean(pending)}
                            required={field !== 'cachedInput'}
                          />
                        ),
                      )}

                      <Button
                        disabled={Boolean(pending)}
                        onClick={() => {
                          setDrafts((previous) =>
                            previous.filter((row) => row.id !== draft.id),
                          );
                          setNotice('');
                        }}
                      >
                        删除
                      </Button>
                    </div>
                  ))}

                  <datalist id={providerListId}>
                    <option value="alibaba.chat" />
                    <option value="deepseek.chat" />
                  </datalist>
                </div>
              ) : (
                <ContentState kind="empty">
                  暂无模型规则。可添加规则覆盖默认估算价。
                </ContentState>
              )
            ) : null}
          </Form>
        </div>
      </Drawer.Surface>
    </Drawer.Root>
  );
}
