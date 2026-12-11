import { Badge } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { Drawer } from '@app/components/design-system/drawer';
import { Notice } from '@app/components/design-system/notice';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import {
  combatV6Request,
  mutationBody,
} from '@app/components/feature/combat-v6/request';
import { useHunts } from '@app/components/feature/hunts/useHunts';
import { ItemPreview } from '@app/components/feature/items/ItemPreview';
import { ItemSlot } from '@app/components/feature/items/ItemSlot';
import type { DisplayItem } from '@app/components/feature/items/presentation/types';
import { SpiritStones } from '@app/components/ui/SpiritStones';
import { apiFetch } from '@app/lib/api/fetch';
import { cn } from '@app/lib/cn';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import type {
  WandererBeastOffer,
  WandererBeastSaleResult,
  WandererDewPurchaseResult,
  WandererIncensePurchaseResult,
  WandererMysteryBagPurchaseResult,
  WandererState,
} from '@daoyou/contracts/wanderer';
import { findItemDefinition } from '@daoyou/game-content/items';
import { BEAST_LURE } from '@daoyou/game-content/items/beasts';
import { MYSTERY_BAGS } from '@daoyou/game-content/items/mystery-bags';
import type { MysteryBagId } from '@daoyou/game-domain/inventory';
import { WANDERER_SUPERIOR_DEW_ID } from '@daoyou/game-rules/wanderer';
import { useState, type ReactNode } from 'react';

type View = 'meet' | 'beasts' | 'stall';
type Received =
  | { kind: 'dew'; quantity: number; line: string }
  | { kind: 'incense'; line: string }
  | {
      kind: 'mystery_bag';
      definitionId: MysteryBagId;
      line: string;
    };

function shelfItem(definitionId: string, quantity: number): DisplayItem {
  return {
    definitionId,
    name: findItemDefinition(definitionId)?.name ?? definitionId,
    quantity,
    instanceData: null,
  };
}

function closingTime(expiresAt: number) {
  return new Date(expiresAt).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function Quote({ children }: { children: ReactNode }) {
  return (
    <p className="text-base leading-8">
      <span className="sr-only">云游商人：</span>
      <span aria-hidden="true">“</span>
      {children}
      <span aria-hidden="true">”</span>
    </p>
  );
}

function StonePrice({ amount }: { amount: number }) {
  return (
    <p className="mt-1 text-center text-sm">
      <SpiritStones amount={amount} className="font-semibold" />
    </p>
  );
}

function choiceClass(tone: 'primary' | 'normal') {
  return cn(
    'border-ink/15 bg-ink/[0.025] focus-visible:outline-crimson enabled:hover:border-crimson/45 enabled:hover:bg-crimson/6 enabled:hover:text-crimson flex w-full cursor-pointer items-start border-l-2 px-4 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] disabled:cursor-not-allowed disabled:opacity-50',
    tone === 'primary' ? 'text-crimson' : 'text-ink',
  );
}

function LoadError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <ContentState kind="error" action={<Button onClick={onRetry}>重试</Button>}>
      {message}
    </ContentState>
  );
}

function Receipt({ received }: { received: Received }) {
  const item =
    received.kind === 'mystery_bag'
      ? shelfItem(received.definitionId, 1)
      : received.kind === 'incense'
        ? shelfItem(BEAST_LURE.id, 1)
        : shelfItem(WANDERER_SUPERIOR_DEW_ID, received.quantity);
  return (
    <div role="status" className="space-y-3">
      <Quote>{received.line}</Quote>
      <div className="w-28">
        <ItemSlot item={item} className="w-full" quantityLabel="奖励" />
      </div>
    </div>
  );
}

export function WandererDrawer({ onClose }: { onClose: () => void }) {
  const [infoDialog] = useState(() => Dialog.createHandle<ReactNode>());
  const stateFeed = useHunts<WandererState>('/api/wanderer', 15000);
  const beastFeed = useHunts<{ beasts: WandererBeastOffer[] }>(
    '/api/wanderer/beasts',
    15000,
  );
  const state = stateFeed.data;
  const [view, setView] = useState<View>('meet');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [received, setReceived] = useState<Received | null>(null);
  const beasts = [...(beastFeed.data?.beasts ?? [])].sort((left, right) => {
    const leftWanted = left.speciesId === state?.wantedSpeciesId;
    const rightWanted = right.speciesId === state?.wantedSpeciesId;
    if (leftWanted !== rightWanted) return leftWanted ? -1 : 1;
    return left.speciesName.localeCompare(right.speciesName, 'zh');
  });

  const openView = (next: View) => {
    setView(next);
    setError('');
    setReceived(null);
  };

  const trade = async (action: () => Promise<Received>) => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      setReceived(await action());
      stateFeed.refresh();
      beastFeed.refresh();
    } catch (cause) {
      setReceived(null);
      setError(cause instanceof Error ? cause.message : '交易没有完成');
      stateFeed.refresh();
      beastFeed.refresh();
    } finally {
      setPending(false);
    }
  };

  const askBeast = (beast: WandererBeastOffer) => {
    if (pending || beast.lead || beast.isLocked) return;
    infoDialog.openWithPayload(
      <Dialog.Surface
        title={'交给游商'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </Dialog.Close>
            <DialogSubmit
              action={() =>
                trade(async () => {
                  const result = await combatV6Request<WandererBeastSaleResult>(
                    '/api/wanderer/beasts',
                    mutationBody({
                      requestId: crypto.randomUUID(),
                      beastId: beast.id,
                      expectedRevision: beast.revision,
                      expectedBottles: beast.bottles,
                    }),
                  );
                  return {
                    kind: 'dew',
                    quantity: result.bottles,
                    line: '这只我收下了。',
                  };
                })
              }
              onComplete={() => infoDialog.close()}
            >
              {'交出'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <p className="text-sm leading-7">
            交出「{beast.name}」，换 {beast.bottles} 瓶上品归元灵露。
          </p>
        }
      </Dialog.Surface>,
    );
  };

  const askIncense = () => {
    if (pending || !state) return;
    const expectedPrice = state.incensePrice;
    infoDialog.openWithPayload(
      <Dialog.Surface
        title={'买下引妖香'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </Dialog.Close>
            <DialogSubmit
              action={() =>
                trade(async () => {
                  await combatV6Request<WandererIncensePurchaseResult>(
                    '/api/wanderer/incense',
                    mutationBody({
                      requestId: crypto.randomUUID(),
                      expectedPrice,
                    }),
                  );
                  return { kind: 'incense', line: '拿好，进山前点燃。' };
                })
              }
              onComplete={() => infoDialog.close()}
            >
              {'买下'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <p className="text-sm leading-7">
            花费 <SpiritStones amount={expectedPrice} />
            ，买 1 份引妖香。
          </p>
        }
      </Dialog.Surface>,
    );
  };

  const askMysteryBag = (bag: (typeof MYSTERY_BAGS)[number]) => {
    if (pending || !state) return;
    const expectedPrice = state.mysteryBagPrices[bag.id];
    const windowId = state.id;
    infoDialog.openWithPayload(
      <Dialog.Surface
        title={'确认购买'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </Dialog.Close>
            <DialogSubmit
              action={() =>
                trade(async () => {
                  const result =
                    await consumeResourceMutation<WandererMysteryBagPurchaseResult>(
                      await apiFetch(
                        '/api/wanderer/mystery-bag',
                        mutationBody({
                          requestId: crypto.randomUUID(),
                          definitionId: bag.id,
                          expectedPrice,
                          windowId,
                        }),
                      ),
                    );
                  return {
                    kind: 'mystery_bag',
                    definitionId: result.definitionId,
                    line: '收进随身物品了，得空再打开。',
                  };
                })
              }
              onComplete={() => infoDialog.close()}
            >
              {'买下'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <div className="space-y-3 text-sm leading-6">
            <ItemPreview
              item={shelfItem(bag.id, 1)}
              options={{ hideQuantity: true }}
            />
            <p>
              花费 <SpiritStones amount={expectedPrice} /> 灵石买 1 个。
            </p>
            <p className="text-ink-secondary text-xs">
              同款涨幅 {bag.purchaseMarkupPercent}%，最高 9,999 万灵石。
            </p>
          </div>
        }
      </Dialog.Surface>,
    );
  };

  const askDew = () => {
    if (pending || !state) return;
    const expectedPrice = state.dewPrice;
    infoDialog.openWithPayload(
      <Dialog.Surface
        title={'买下灵露'}
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              {'再想想'}
            </Dialog.Close>
            <DialogSubmit
              action={() =>
                trade(async () => {
                  await combatV6Request<WandererDewPurchaseResult>(
                    '/api/wanderer/dew',
                    mutationBody({
                      requestId: crypto.randomUUID(),
                      expectedPrice,
                    }),
                  );
                  return { kind: 'dew', quantity: 1, line: '拿好。' };
                })
              }
              onComplete={() => infoDialog.close()}
            >
              {'买下'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {
          <p className="text-sm leading-7">
            花费 <SpiritStones amount={expectedPrice} />
            ，买 1 瓶上品归元灵露。
          </p>
        }
      </Dialog.Surface>,
    );
  };

  return (
    <>
      <Drawer.Root
        open={true}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Drawer.Surface title="云游商人" closeLabel="告辞" size="lg">
          {view === 'meet' ? (
            <div className="space-y-5">
              {stateFeed.error ? (
                <LoadError
                  message={stateFeed.error}
                  onRetry={stateFeed.refresh}
                />
              ) : null}
              {state ? (
                <div className="space-y-3">
                  <div className="flex justify-center py-2">
                    <BeastIcon
                      speciesId={state.wantedSpeciesId}
                      isMutant
                      className="text-8xl"
                    />
                  </div>
                  <div className="space-y-2 text-center">
                    <Quote>
                      {state.wantedSpeciesName}
                      我找了一路。你要是带着，我愿拿灵露来换。
                    </Quote>
                    <p className="text-ink-secondary text-sm leading-6">
                      {state.regionName}这一带我还转转，大约{' '}
                      {closingTime(state.expiresAt)} 就走。
                    </p>
                  </div>
                </div>
              ) : stateFeed.error ? null : (
                <Notice>正在打听这位游商。</Notice>
              )}
              <div className="space-y-1.5">
                <button
                  type="button"
                  className={choiceClass('primary')}
                  disabled={!state || pending}
                  onClick={() => openView('beasts')}
                >
                  我这儿有变异灵兽
                </button>
                <button
                  type="button"
                  className={choiceClass('normal')}
                  disabled={!state || pending}
                  onClick={() => openView('stall')}
                >
                  看看你摊上的货
                </button>
              </div>
            </div>
          ) : null}

          {view === 'beasts' ? (
            <div className="space-y-4">
              <Button disabled={pending} onClick={() => openView('meet')}>
                先不交
              </Button>
              {error ? (
                <p role="alert" className="text-crimson text-sm leading-6">
                  {error}
                </p>
              ) : null}
              {received ? <Receipt received={received} /> : null}
              {beastFeed.error ? (
                <LoadError
                  message={beastFeed.error}
                  onRetry={beastFeed.refresh}
                />
              ) : null}
              {!beastFeed.error && !beastFeed.data ? (
                <Notice>正在清点你的灵兽。</Notice>
              ) : null}
              {!beastFeed.error && beastFeed.data && beasts.length === 0 ? (
                <ContentState kind="empty">
                  你没有可交给他的变异灵兽。
                </ContentState>
              ) : null}
              <ul className="space-y-2">
                {beasts.map((beast) => {
                  const wanted = beast.speciesId === state?.wantedSpeciesId;
                  return (
                    <li key={beast.id}>
                      <button
                        type="button"
                        disabled={
                          pending || beast.lead || beast.isLocked || !state
                        }
                        onClick={() => askBeast(beast)}
                        className="bg-paper border-ink/20 hover:border-crimson/50 focus-visible:outline-crimson flex w-full min-w-0 items-center gap-4 border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <BeastIcon
                          speciesId={beast.speciesId}
                          isMutant
                          className="shrink-0 text-6xl"
                        />
                        <span className="min-w-0 flex-1 space-y-1 text-sm">
                          <span className="flex flex-wrap items-center gap-2 text-base">
                            <span className="truncate">{beast.name}</span>
                            {wanted ? <Badge tone="info">心仪</Badge> : null}
                          </span>
                          <span className="text-ink-secondary block">
                            {beast.speciesName} ·{' '}
                            <span className="font-mono">{beast.level}</span>级
                          </span>
                          <span className="block">
                            <span className="font-mono font-semibold">
                              {beast.bottles}
                            </span>{' '}
                            瓶上品归元灵露
                          </span>
                          {beast.isLocked ? (
                            <span className="text-ink-secondary block">
                              已锁定，请先解锁
                            </span>
                          ) : beast.lead ? (
                            <span className="text-ink-secondary block">
                              正在首发，先取消首发
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {view === 'stall' ? (
            <div className="space-y-4">
              <Button disabled={pending} onClick={() => openView('meet')}>
                先不看
              </Button>
              {error ? (
                <p role="alert" className="text-crimson text-sm leading-6">
                  {error}
                </p>
              ) : null}
              {received ? <Receipt received={received} /> : null}
              {stateFeed.error ? (
                <LoadError
                  message={stateFeed.error}
                  onRetry={stateFeed.refresh}
                />
              ) : null}
              {!state && !stateFeed.error ? (
                <Notice>正在打听这位游商。</Notice>
              ) : null}
              {state ? (
                <div className="grid grid-cols-2 items-start gap-3">
                  <div className="w-full max-w-28 justify-self-center">
                    <ItemSlot
                      item={shelfItem(BEAST_LURE.id, 1)}
                      className="w-full"
                      quantityLabel="奖励"
                      disabled={pending}
                    >
                      {(close) => (
                        <Button
                          disabled={pending}
                          onClick={() => {
                            close();
                            askIncense();
                          }}
                        >
                          买下
                        </Button>
                      )}
                    </ItemSlot>
                    <StonePrice amount={state.incensePrice} />
                  </div>
                  <div className="w-full max-w-28 justify-self-center">
                    <ItemSlot
                      item={shelfItem(WANDERER_SUPERIOR_DEW_ID, 1)}
                      className="w-full"
                      quantityLabel="奖励"
                      disabled={pending}
                    >
                      {(close) => (
                        <Button
                          disabled={pending}
                          onClick={() => {
                            close();
                            askDew();
                          }}
                        >
                          买下
                        </Button>
                      )}
                    </ItemSlot>
                    <StonePrice amount={state.dewPrice} />
                  </div>
                </div>
              ) : null}
              {state ? (
                <section className="border-ink/15 space-y-2 border-t pt-3">
                  <h3 className="font-semibold">神秘储物袋</h3>
                  <p className="text-ink-secondary text-xs">
                    同款袋子按你本轮的购买量涨价，每日{' '}
                    {closingTime(state.expiresAt)} 恢复起售价。
                  </p>
                  <div className="grid grid-cols-3 items-start gap-3">
                    {MYSTERY_BAGS.map((bag) => (
                      <div
                        key={bag.id}
                        className="w-full max-w-28 justify-self-center"
                      >
                        <ItemSlot
                          item={shelfItem(bag.id, 1)}
                          className="w-full"
                        >
                          {(close) => (
                            <Button
                              disabled={pending}
                              onClick={() => {
                                close();
                                askMysteryBag(bag);
                              }}
                            >
                              买下
                            </Button>
                          )}
                        </ItemSlot>
                        <p className="text-ink-secondary mt-1 text-center text-xs">
                          {bag.bagType}
                        </p>
                        <StonePrice amount={state.mysteryBagPrices[bag.id]} />
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </Drawer.Surface>
      </Drawer.Root>
      <Dialog.Root handle={infoDialog}>{({ payload }) => payload}</Dialog.Root>
    </>
  );
}
