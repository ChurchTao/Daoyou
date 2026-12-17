import { Button, ButtonLink } from '@app/components/design-system/button';
import { SelectField, SelectOption } from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { requestAutoStrategy, useAutoStrategy } from '@app/lib/api/autoStrategy';
import { useState } from 'react';

const slots = [0, 1, 2] as const;

export function AutoStrategyQuickSwitch() {
  const { view, load, error, refresh } = useAutoStrategy();
  const [busy, setBusy] = useState(false);
  const toast = Toast.useToastManager();
  const book = view?.book;
  const saved = slots.filter((slot) => book?.slots[slot]);

  async function switchPlan(value: string) {
    if (!view || !book || busy) return;
    const slot = saved.find((index) => String(index) === value);
    if (slot === undefined && value !== 'default') return;
    if ((slot ?? null) === book.activeSlot) return;
    const base = { pathId: view.pathId, expectedRevision: book.revision };
    setBusy(true);
    try {
      const result = await requestAutoStrategy(
        slot === undefined
          ? { ...base, op: 'useDefault' }
          : { ...base, op: 'activate', slot },
      );
      load(result);
      toast.add({ type: 'success', title: '自动战术已切换，下一场生效' });
    } catch (e) {
      toast.add({ type: 'error', title: e instanceof Error ? e.message : '切换失败' });
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 py-1 text-sm">
      <h3 className="shrink-0 font-semibold">自动战术</h3>
      {error ? (
        <div className="text-ink-secondary">
          {error}
          <Button onClick={refresh}>重试</Button>
        </div>
      ) : !book ? (
        <span role="status">读取中…</span>
      ) : saved.length === 0 ? (
        <div className="text-ink-secondary">
          默认打法 <ButtonLink href="/game/settings?tab=auto">配置</ButtonLink>
        </div>
      ) : (
        <SelectField
          size="sm"
          aria-label="自动战术"
          containerClassName="min-w-0"
          value={book.activeSlot ?? 'default'}
          disabled={busy}
          onValueChange={switchPlan}
        >
          <SelectOption value="default">默认打法</SelectOption>
          {saved.map((slot) => (
            <SelectOption key={slot} value={slot}>
              {book.slots[slot]?.name}
            </SelectOption>
          ))}
        </SelectField>
      )}
    </div>
  );
}
