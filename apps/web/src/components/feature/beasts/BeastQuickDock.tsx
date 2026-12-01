import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import { FloatingDock } from '@app/components/game-shell/FloatingDock';
import { useInkUI } from '@app/components/providers/InkUIProvider';
import { GameIcon } from '@app/components/ui/GameIcon';
import { InkButton } from '@app/components/ui/InkButton';
import { InkChoiceButton } from '@app/components/ui/InkChoiceButton';
import { InkDetailDrawer } from '@app/components/ui/InkDetailDrawer';
import { apiFetch } from '@app/lib/api/fetch';
import { useInventoryBag } from '@app/lib/resources/bag';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import { useStory } from '@app/lib/story/useStory';
import type {
  BeastPickerPage,
  BeastRecoveryRequest,
} from '@daoyou/contracts/beasts';
import type { InventoryView } from '@daoyou/contracts/inventory';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';
import { carriedBeastIds } from '@daoyou/game-rules/beasts/growth';
import {
  beastVitals,
  canDeployBeast,
} from '@daoyou/game-rules/beasts/projection';
import { formatFullGameNumber } from '@daoyou/game-rules/presentation/numbers';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { BeastIcon } from './BeastIcon';
import { quoteBeastRest, restBeasts } from './beastRecovery';

const RecoveryItems = lazy(() => import('./BeastQuickRecoveryItems'));

const base = '/api/combat-v6/beasts';
type Bag = Pick<
  BeastPickerPage,
  'beasts' | 'lineup' | 'ownerLevel' | 'spiritStones'
>;
type Vitals = ReturnType<typeof beastVitals>;
type BagItem = InventoryView['items'][number];
type Props = {
  sceneId?: string;
  blockedReason?: string;
  restActivity?: BeastRecoveryRequest['activity'];
  onRecovery?: () => void;
};

export function BeastQuickDock({ sceneId, ...props }: Props) {
  const { story } = useStory();
  return story &&
    storySceneOpen(story.unlocked, 'beasts') &&
    storySceneOpen(story.unlocked, sceneId) ? (
    <BeastQuickDockContent {...props} />
  ) : null;
}

function BeastQuickDockContent({
  blockedReason: reason,
  restActivity,
  onRecovery,
}: Props) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [pickerError, setPickerError] = useState<string>();
  const [view, setView] = useState<Bag>();
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const active = useRef(false);
  const drawerBody = useRef<HTMLDivElement>(null);
  const read = useRef<AbortController>(null);
  const { pushToast } = useInkUI();

  const refresh = useCallback(() => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    return combatV6Request<BeastPickerPage>(`${base}/picker?location=bag`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((next) => {
        if (controller.signal.aborted) return;
        setView(next);
        setReadError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setReadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setReading(false);
      });
  }, []);
  const reload = useCallback(() => {
    setReading(true);
    return refresh();
  }, [refresh]);
  useEffect(() => {
    active.current = true;
    void refresh();
    const onFocus = () => {
      if (!busy.current) void reload();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      active.current = false;
      window.removeEventListener('focus', onFocus);
      read.current?.abort();
    };
  }, [refresh, reload]);

  const carried = view ? carriedBeastIds(view.beasts, view.lineup) : [];
  const beasts = carried.flatMap((id) => {
    const beast = view?.beasts.find((entry) => entry.id === id);
    return beast ? [beast] : [];
  });
  const lead = beasts.find(({ id }) => id === view?.lineup.leadBeastId);
  const vitals = lead && beastVitals(lead);
  const showPicker = !reason && beasts.length > (lead ? 1 : 0);
  const unavailable = reading || readError || pending;
  const pickerStatus = pending
    ? '正在切换首发……'
    : readError
      ? '灵兽状态读取失败，请关闭弹窗后重试。'
      : (pickerError ?? (reading ? '正在核对灵兽状态……' : undefined));
  const inventory = useInventoryBag(open && !!lead && !reason);

  async function perform(action: () => Promise<void>, success: string) {
    if (busy.current || unavailable) return;
    busy.current = true;
    if (!choosing) drawerBody.current?.focus({ preventScroll: true });
    setPending(true);
    try {
      await action();
      if (active.current) pushToast({ message: success, tone: 'success' });
    } catch (error) {
      if (active.current) {
        const message =
          error instanceof Error ? error.message : '灵兽操作未完成';
        if (choosing) setPickerError(message);
        pushToast({ message, tone: 'warning' });
        await reload();
      }
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }

  function switchTo(beast: SummonedBeast) {
    if (
      !view ||
      reason ||
      unavailable ||
      !canDeployBeast(beast, view.ownerLevel)
    )
      return;
    setPickerError(undefined);
    void perform(async () => {
      setView(
        await combatV6Request<Bag>(
          `${base}/lineup`,
          mutationBody(
            { ...view.lineup, carriedBeastIds: carried, leadBeastId: beast.id },
            'PUT',
          ),
        ),
      );
      setChoosing(false);
    }, `已设 ${beast.name} 为首发`);
  }

  function feed(item: BagItem, quantity: number, closePreview: () => void) {
    if (!lead || reason || inventory.isRefreshing) return;
    void perform(async () => {
      try {
        await consumeResourceMutation(
          await apiFetch(
            '/api/combat-v6/inventory',
            mutationBody({
              action: 'feed',
              id: item.id,
              revision: item.revision,
              beastId: lead.id,
              beastRevision: lead.revision,
              quantity,
            }),
          ),
        );
      } finally {
        closePreview();
        inventory.invalidate();
      }
      if (active.current) {
        await reload();
        if (active.current) onRecovery?.();
      }
    }, `已为 ${lead.name} 服用 ${item.name}`);
  }

  const bagRest =
    open && beasts.length > 0 && (!reason || restActivity)
      ? quoteBeastRest(beasts)
      : undefined;
  const stones = view?.spiritStones ?? 0;
  function rest() {
    if (!bagRest?.cost || bagRest.cost > stones) return;
    void perform(async () => {
      setView(
        await restBeasts({
          requestId: crypto.randomUUID(),
          scope: 'bag',
          expectedCost: bagRest.cost,
          beasts: bagRest.beasts,
          activity: restActivity,
        }),
      );
      if (active.current) onRecovery?.();
    }, '袋内灵兽已休养');
  }

  function close() {
    setOpen(false);
    setChoosing(false);
  }

  function openPicker() {
    setPickerError(undefined);
    setChoosing(true);
  }

  return (
    <>
      <FloatingDock
        id="beast"
        initialEdge="right"
        initialRatio={0.54}
        label={
          lead && vitals
            ? `灵兽 · ${lead.name} · 气血 ${vitals.hp}/${vitals.maxHp} · 法力 ${vitals.mp}/${vitals.maxMp}`
            : '灵兽'
        }
        title="灵兽"
        icon={
          lead ? (
            <BeastIcon
              speciesId={lead.speciesId}
              isMutant={lead.isMutant}
              className="text-[1.875rem]"
            />
          ) : (
            <GameIcon value="🐾" className="text-lg" />
          )
        }
        edgeDecoration={
          vitals ? <BeastDockOutline vitals={vitals} /> : undefined
        }
        expanded={open}
        onOpen={() => {
          setOpen(true);
          if (!busy.current) void reload();
        }}
      />
      <InkDetailDrawer
        isOpen={open}
        title="灵兽"
        size="sm"
        onClose={close}
        footer={
          bagRest ? (
            <div className="flex justify-end">
              <InkButton
                className="min-h-11 gap-1"
                variant="primary"
                disabled={unavailable || !bagRest.cost || bagRest.cost > stones}
                onClick={rest}
              >
                <GameIcon value="💤" />
                一键休养
                {bagRest.cost > 0 ? (
                  <span className="text-xs tracking-normal">
                    ·{' '}
                    <span className="font-mono">
                      {formatFullGameNumber(bagRest.cost)}
                    </span>{' '}
                    灵石
                    {bagRest.cost > stones ? '（不足）' : ''}
                  </span>
                ) : null}
              </InkButton>
            </div>
          ) : null
        }
      >
        <div ref={drawerBody} tabIndex={-1} className="space-y-5 outline-none">
          {readError ? (
            <div
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
              role="status"
            >
              <span className="text-ink-secondary">灵兽状态读取失败。</span>
              <InkButton onClick={() => void reload()}>重试</InkButton>
            </div>
          ) : !view ? (
            <p role="status" className="text-ink-secondary text-sm">
              正在读取灵兽……
            </p>
          ) : null}
          {lead && vitals ? (
            <section aria-label="首发灵兽" className="space-y-3">
              <div className="flex items-center gap-3">
                <BeastIcon
                  speciesId={lead.speciesId}
                  isMutant={lead.isMutant}
                  className="shrink-0 text-6xl"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold">{lead.name}</h3>
                  <p className="text-ink-secondary mt-1 text-xs">
                    首发 · <span className="font-mono">{lead.level}</span> 级
                  </p>
                </div>
                {showPicker ? (
                  <InkButton
                    variant="secondary"
                    className="min-h-11"
                    onClick={openPicker}
                  >
                    切换首发
                  </InkButton>
                ) : null}
              </div>
              <VitalsRows vitals={vitals} />
            </section>
          ) : view ? (
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <p className="text-ink-secondary text-sm">
                {beasts.length ? '尚未设置首发灵兽。' : '灵兽袋为空。'}
              </p>
              {showPicker ? (
                <InkButton
                  variant="primary"
                  className="min-h-11"
                  onClick={openPicker}
                >
                  设置首发
                </InkButton>
              ) : null}
            </div>
          ) : null}
          {reason ? (
            <p className="text-ink-secondary text-sm">{reason}</p>
          ) : null}
          {view && lead && !reason ? (
            <section
              aria-label="恢复与延寿药果"
              className="border-ink/15 space-y-2 border-t border-dashed pt-4"
            >
              <h3 className="text-sm font-semibold">恢复与延寿药果</h3>
              {inventory.error ? (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <p className="text-ink-secondary">储物袋读取失败。</p>
                  <InkButton onClick={() => void inventory.reload()}>
                    重试
                  </InkButton>
                </div>
              ) : inventory.loading ? (
                <p className="text-ink-secondary text-sm">正在读取储物袋……</p>
              ) : (
                <Suspense
                  fallback={
                    <p role="status" className="text-ink-secondary text-sm">
                      正在读取恢复与延寿药果……
                    </p>
                  }
                >
                  <RecoveryItems
                    items={inventory.data?.items ?? []}
                    beast={lead}
                    ownerLevel={view.ownerLevel}
                    disabled={unavailable || inventory.isRefreshing}
                    onFeed={feed}
                  />
                </Suspense>
              )}
            </section>
          ) : null}
        </div>
      </InkDetailDrawer>
      {open && choosing && view && showPicker ? (
        <LeadPicker
          beasts={beasts}
          leadId={lead?.id}
          ownerLevel={view.ownerLevel}
          disabled={unavailable}
          status={pickerStatus}
          fallbackFocus={drawerBody}
          onChoose={switchTo}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}

function LeadPicker({
  beasts,
  leadId,
  ownerLevel,
  disabled,
  status,
  fallbackFocus,
  onChoose,
  onClose,
}: {
  beasts: readonly SummonedBeast[];
  leadId?: string;
  ownerLevel: number;
  disabled: boolean;
  status?: string;
  fallbackFocus: RefObject<HTMLDivElement | null>;
  onChoose: (beast: SummonedBeast) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const fallback = fallbackFocus.current;
    dialog.showModal();
    return () => {
      dialog.close();
      queueMicrotask(() => {
        if (fallback?.isConnected && document.activeElement === document.body)
          fallback.focus({ preventScroll: true });
      });
    };
  }, [fallbackFocus]);

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="bg-bgpaper text-ink border-ink/20 fixed inset-0 m-auto h-fit w-[calc(100%-1.5rem)] max-w-md overflow-hidden border shadow-xl backdrop:bg-black/40"
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <header className="border-ink/15 flex min-h-12 items-center justify-between gap-2 border-b px-3 sm:px-4">
        <h2 id={titleId} className="text-base font-semibold">
          {leadId ? '切换首发' : '设置首发'}
        </h2>
        <InkButton variant="secondary" className="min-h-11" onClick={onClose}>
          关闭
        </InkButton>
      </header>
      <div className="battle-scroll max-h-[min(65dvh,28rem)] overflow-y-auto overscroll-contain p-3 sm:p-4">
        {status ? (
          <p role="status" className="text-ink-secondary mb-2 text-sm">
            {status}
          </p>
        ) : null}
        <ul aria-label="袋内灵兽" className="grid grid-cols-2 gap-2">
          {beasts.map((beast) => {
            const selected = beast.id === leadId;
            const eligible = canDeployBeast(beast, ownerLevel);
            return (
              <li key={beast.id} className="min-w-0">
                <InkChoiceButton
                  layout="card"
                  selected={selected}
                  disabled={selected || disabled || !eligible}
                  onClick={() => onChoose(beast)}
                  className={`focus-visible:outline-crimson grid h-full content-start gap-2 p-2.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] ${selected ? 'disabled:opacity-100' : ''}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <BeastIcon
                      speciesId={beast.speciesId}
                      isMutant={beast.isMutant}
                      className="shrink-0 text-3xl"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm leading-5 break-all">
                        {beast.name}
                      </span>
                      <span className="text-ink-secondary block text-xs">
                        <span className="font-mono">{beast.level}</span> 级
                        {selected ? (
                          <span className="text-crimson"> · 首发</span>
                        ) : null}
                      </span>
                    </span>
                  </span>
                  {vitalValues(beastVitals(beast)).map(
                    ([label, current, max, tone]) => (
                      <span key={label} className="grid gap-1">
                        <span className="text-ink-secondary flex flex-wrap justify-between gap-x-1 text-xs">
                          <span>{label}</span>
                          <span className="font-mono">
                            {current}/{max}
                          </span>
                        </span>
                        <Meter current={current} max={max} tone={tone} />
                      </span>
                    ),
                  )}
                  {!selected && !eligible ? (
                    <span className="text-ink-secondary text-xs">
                      等级或寿元未满足出战条件
                    </span>
                  ) : null}
                </InkChoiceButton>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>,
    document.body,
  );
}

function resourcePercent(current: number, max: number) {
  return max > 0 ? Math.max(0, Math.min(100, (current / max) * 100)) : 0;
}

function BeastDockOutline({ vitals }: { vitals: Vitals }) {
  const outline = useRef<SVGSVGElement>(null);
  const hpPath = useId();
  const mpPath = useId();
  useLayoutEffect(() => {
    const svg = outline.current;
    if (!svg) return;
    const hp = svg.querySelector('[data-vital="hp"]');
    const mp = svg.querySelector('[data-vital="mp"]');

    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      const center = height / 2;
      const inset = 3;
      const radius = center - inset;
      if (radius <= 0) return;
      hp?.setAttribute(
        'd',
        `M ${width} ${inset} H ${center} A ${radius} ${radius} 0 0 0 ${inset} ${center}`,
      );
      mp?.setAttribute(
        'd',
        `M ${width} ${height - inset} H ${center} A ${radius} ${radius} 0 0 1 ${inset} ${center}`,
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  return (
    <svg ref={outline} className="block size-full" fill="none" strokeWidth="3">
      <defs>
        <path data-vital="hp" id={hpPath} pathLength="100" />
        <path data-vital="mp" id={mpPath} pathLength="100" />
      </defs>
      <use href={`#${hpPath}`} stroke="var(--color-ink-border)" />
      <use href={`#${mpPath}`} stroke="var(--color-ink-border)" />
      <use
        href={`#${hpPath}`}
        stroke="var(--color-resource-hp)"
        strokeDasharray={`${resourcePercent(vitals.hp, vitals.maxHp)} 100`}
      />
      <use
        href={`#${mpPath}`}
        stroke="var(--color-resource-mp)"
        strokeDasharray={`${resourcePercent(vitals.mp, vitals.maxMp)} 100`}
      />
    </svg>
  );
}

function Meter({
  current,
  max,
  tone,
}: {
  current: number;
  max: number;
  tone: string;
}) {
  return (
    <span className="bg-ink/10 block h-1 overflow-hidden rounded-full">
      <span
        className={`block h-full ${tone}`}
        style={{
          width: `${resourcePercent(current, max)}%`,
        }}
      />
    </span>
  );
}

function vitalValues({ hp, mp, maxHp, maxMp }: Vitals) {
  return [
    ['气血', hp, maxHp, 'bg-resource-hp'],
    ['法力', mp, maxMp, 'bg-resource-mp'],
  ] as const;
}

function VitalsRows({ vitals }: { vitals: Vitals }) {
  return (
    <dl className="space-y-2">
      {vitalValues(vitals).map(([label, current, max, tone]) => (
        <div
          key={label}
          className="grid grid-cols-[auto_minmax(1rem,1fr)_auto] items-center gap-2 text-sm"
        >
          <dt>{label}</dt>
          <dd aria-hidden="true">
            <Meter current={current} max={max} tone={tone} />
          </dd>
          <dd className="text-ink-secondary font-mono text-xs">
            {current.toLocaleString()}/{max.toLocaleString()}
          </dd>
        </div>
      ))}
    </dl>
  );
}
