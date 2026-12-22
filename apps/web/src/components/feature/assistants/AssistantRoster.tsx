import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { OptionStrip } from '@app/components/design-system/tabs';
import { apiFetch } from '@app/lib/api/fetch';
import { useCultivatorCurrency } from '@app/lib/resources/player';
import type {
  AssistantDirectory,
  AssistantInfo,
} from '@daoyou/contracts/assistants';
import type { AssistantPreset } from '@daoyou/game-domain/assistants';
import { useEffect, useState } from 'react';
import { roles } from './roles';

export type Companion = AssistantDirectory['characters'][number];
function availability(c: Companion) {
  if (!c.available) return c.price === null ? '暂不可用' : '未结识';
  return c.owned ? '已结识' : '本周免费';
}
function Skills({ id }: { id: string }) {
  const [info, setInfo] = useState<AssistantInfo>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/assistants/${id}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: AssistantInfo = await r.json();
        if (!controller.signal.aborted) setInfo(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id]);
  if (error)
    return (
      <ContentState kind="error">暂时无法查阅神通，请稍后重试。</ContentState>
    );
  if (!info) return <p>正在查阅神通……</p>;
  return (
    <Disclosure>
      <DisclosureSummary>
        {info.realm}
        {info.realmStage} · 可用神通
      </DisclosureSummary>
      <dl className="space-y-2">
        {info.skills.map((s) => (
          <div key={s.name}>
            <dt className="font-semibold">{s.name}</dt>
            <dd className="text-ink-secondary">{s.description}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}

export function AssistantRoster({
  directory,
  slots,
  seat,
  onSelect,
  onPurchase,
  busy,
  expires,
}: {
  directory: AssistantDirectory;
  slots: AssistantPreset['slots'];
  seat: number;
  onSelect: (c: Companion) => void;
  onPurchase: (c: Companion) => Promise<void>;
  busy: boolean;
  expires: string;
}) {
  const [filter, setFilter] = useState('all');
  const [detail, setDetail] = useState<string>();
  const [quote, setQuote] = useState<number>();
  const { characters } = directory;
  const currency = useCultivatorCurrency(quote !== undefined);
  const reputation =
    currency.error || currency.isRefreshing
      ? undefined
      : currency.data?.reputation;
  const current = characters.find((c) => c.id === slots[seat]);
  const person = characters.find((c) => c.id === detail);
  const inTeam = (c: Companion) =>
    characters.some(
      (other) => other.personId === c.personId && slots.includes(other.id),
    );
  const replacement = (c: Companion) =>
    !!current &&
    !current.available &&
    c.available &&
    !inTeam(c) &&
    c.role === current.role;
  const candidates = characters
    .filter((c) => filter === 'all' || c.role === filter)
    .sort(
      (a, b) =>
        Number(replacement(b)) - Number(replacement(a)) ||
        Number(b.available) - Number(a.available),
    );
  const invite = (c: Companion) =>
    inTeam(c) ? (
      <span className="text-teal text-sm">已在阵中</span>
    ) : c.available ? (
      <Button
        disabled={busy}
        aria-label={`${current ? '换上' : '邀请'}${c.name}`}
        onClick={() => {
          onSelect(c);
          setDetail(undefined);
        }}
      >
        {current ? '换上' : '邀请'}
      </Button>
    ) : null;
  const destination = `第${'一二三'[seat]}席 · ${current?.name ?? '空席'}`;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="font-semibold">{destination}</h2>
        <span className="text-ink-secondary text-xs">
          周免至 <span className="font-mono">{expires}</span>（北京时间）
        </span>
      </div>
      <OptionStrip
        label="按职责筛选"
        value={filter}
        onValueChange={setFilter}
        options={[
          { value: 'all', label: '全部' },
          ...Object.entries(roles).map(([value, label]) => ({ value, label })),
        ]}
      />
      <ul className="divide-ink/10 divide-y">
        {candidates.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-x-2 py-2.5"
          >
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <strong>{c.name}</strong>
              <span className="text-sm">{roles[c.role]}</span>
              <span
                className={
                  c.available
                    ? 'text-teal text-xs'
                    : 'text-ink-secondary text-xs'
                }
              >
                {replacement(c) ? '同职责可替换' : availability(c)}
              </span>
            </div>
            <div className="flex items-center">
              <Button
                variant="secondary"
                aria-label={`查看${c.name}`}
                onClick={() => {
                  setQuote(undefined);
                  setDetail(c.id);
                }}
              >
                详情
              </Button>
              {invite(c)}
            </div>
            <p className="text-ink-secondary basis-full text-sm leading-6">
              {c.behavior}
            </p>
          </li>
        ))}
      </ul>
      {!candidates.length && (
        <ContentState kind="no-results">暂时没有这一职责的道友。</ContentState>
      )}
      <Dialog.Root
        open={!!person}
        onOpenChange={(open) => {
          if (!open) {
            setDetail(undefined);
            setQuote(undefined);
          }
        }}
      >
        {person && (
          <Dialog.Surface
            title={quote === undefined ? person.name : `永久结识${person.name}`}
            footer={
              <DialogActions>
                {quote === undefined ? (
                  <>
                    <DialogDismiss />
                    {person.price !== null && (
                      <Button onClick={() => setQuote(person.price!)}>
                        结识
                      </Button>
                    )}
                    {invite(person)}
                  </>
                ) : (
                  <>
                    <Button
                      disabled={busy}
                      variant="secondary"
                      onClick={() => setQuote(undefined)}
                    >
                      返回
                    </Button>
                    {quote === person.price &&
                      reputation !== undefined &&
                      reputation >= quote && (
                        <DialogSubmit
                          action={async () => {
                            try {
                              await onPurchase(person);
                            } catch (error) {
                              await currency.reload();
                              throw error;
                            }
                          }}
                          onComplete={() => {
                            setDetail(undefined);
                            setQuote(undefined);
                          }}
                        >
                          确认结识
                        </DialogSubmit>
                      )}
                  </>
                )}
              </DialogActions>
            }
          >
            <div className="space-y-3 text-sm leading-6">
              <p>
                {person.sectName} · {person.pathName} · {roles[person.role]}
              </p>
              {quote === undefined ? (
                <>
                  <p>{person.behavior}</p>
                  <p className="text-teal">
                    {availability(person)}
                    {person.weekly &&
                      !person.owned &&
                      `至 ${expires}（北京时间）`}
                  </p>
                  {person.available && !inTeam(person) && (
                    <p>
                      {current
                        ? `将替换第${'一二三'[seat]}席的${current.name}`
                        : `将邀请至第${'一二三'[seat]}席`}
                      。
                    </p>
                  )}
                  {person.price !== null && (
                    <p>
                      永久结识需{' '}
                      <span className="font-mono">{person.price}</span> 声望
                    </p>
                  )}
                  {(person.available || person.price !== null) && (
                    <Skills key={person.id} id={person.id} />
                  )}
                </>
              ) : (
                <>
                  {person.weekly && (
                    <p className="text-teal">
                      本周可免费同行，结识后不受轮换影响。
                    </p>
                  )}
                  {currency.error ? (
                    <ContentState
                      kind="error"
                      action={
                        <Button onClick={() => void currency.retry()}>
                          重试
                        </Button>
                      }
                    >
                      暂时无法读取声望。
                    </ContentState>
                  ) : reputation === undefined ? (
                    <p>正在读取声望……</p>
                  ) : (
                    <p>
                      现有声望 <span className="font-mono">{reputation}</span>
                      ，消耗 <span className="font-mono">{quote}</span>，
                      {reputation >= quote ? '结余' : '还差'}{' '}
                      <span className="font-mono">
                        {Math.abs(reputation - quote)}
                      </span>
                      。
                    </p>
                  )}
                  <p className="text-crimson">
                    仅当前修士永久拥有，确认后不可撤销。
                  </p>
                  {quote !== person.price && (
                    <p role="alert">报价已变化，请返回重新查看。</p>
                  )}
                </>
              )}
            </div>
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </section>
  );
}
