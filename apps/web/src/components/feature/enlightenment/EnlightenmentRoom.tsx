import { Button, ButtonLink } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import {
  inventoryFilterActive,
  matchesInventoryFilters,
} from '@app/components/feature/items/inventoryFilterModel';
import { GameSceneFrame } from '@app/components/game-shell/GameSceneFrame';
import { GameIcon } from '@app/components/ui/GameIcon';
import { GameImage } from '@app/components/ui/GameImage';
import { formatRatioPercent } from '@daoyou/game-rules/presentation/numbers';

import { cn } from '@app/lib/cn';
import { REALM_VALUES } from '@daoyou/constants/realms';
import {
  CHARACTER_MANUALS_V1,
  ENLIGHTENMENT_REALMS,
} from '@daoyou/game-content/manuals';
import { enlightenmentQualityCap } from '@daoyou/game-rules/manuals';
import { isAdvancedManual } from '@daoyou/game-rules/manuals/projection';
import { useState } from 'react';
import { CraftInventoryPanel } from '../items/CraftInventoryPanel';
import { InventoryItems } from '../items/InventoryItems';
import { ItemSlot } from '../items/ItemSlot';
import {
  useEnlightenmentSession,
  type EnlightenmentSession,
} from './useEnlightenmentSession';

const positions = [
  'left-[12%] top-[24%]',
  'left-[88%] top-[24%]',
  'left-[12%] top-[76%]',
  'left-[88%] top-[76%]',
];

function Probabilities({ session }: { session: EnlightenmentSession }) {
  if (!session.preview) return null;
  return (
    <div className="space-y-1 text-xs" aria-label="本次产出概率">
      {ENLIGHTENMENT_REALMS.map((realm, i) =>
        session.preview!.probabilities[i] > 0 ? (
          <p key={realm} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {i >= 4 ? `高阶功法 · ${realm}传承` : `${realm}基础功法`}
              {session.view &&
              REALM_VALUES.indexOf(realm) >
                REALM_VALUES.indexOf(session.view.realm) ? (
                <span className="text-ink-secondary"> · 尚不可修习</span>
              ) : null}
            </span>
            <span className="font-mono">
              {formatRatioPercent(session.preview!.probabilities[i])}
            </span>
          </p>
        ) : null,
      )}
      {session.preview.successChance < 1 ? (
        <p className="text-ink-secondary flex justify-between gap-3">
          <span>未能悟得功法</span>
          <span className="font-mono">
            {formatRatioPercent(1 - session.preview.successChance)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
function MaterialPicker({ session }: { session: EnlightenmentSession }) {
  return (
    <CraftInventoryPanel
      source={session.source}
      onSource={session.setSource}
      view={session.inventory}
      loading={session.inventoryLoading}
      error={session.inventoryError}
      filter={session.filter}
      onFilter={session.setFilter}
      kindDisabled
      onPage={session.storage.setPage}
      onReload={session.reloadInventory}
    >
      <p className="text-ink-secondary text-xs">
        {session.view
          ? `可参悟${enlightenmentQualityCap(session.view.realm)}及以下功法典籍`
          : '正在核对境界……'}
      </p>
      <InventoryItems
        items={
          session.source === 'bag' && inventoryFilterActive(session.filter)
            ? (session.inventory?.items ?? []).filter((item) =>
                matchesInventoryFilters(item, session.filter),
              )
            : (session.inventory?.items ?? [])
        }
        location={session.source}
        compact={
          session.source === 'bag' && inventoryFilterActive(session.filter)
        }
        quickTouchHint
        slotProps={(item) => {
          const reason = item ? session.itemProblem(item) : null;
          const used = item ? (session.quantities.get(item.id) ?? 0) : 0;
          const unavailable = !!reason || (!!item && used >= item.quantity);
          return {
            disabled: session.pickerLocked || unavailable,
            quickOnTouch: true,
            badge: used
              ? { text: `已选${used}`, tone: 'accent' as const }
              : item && !reason
                ? { text: '可选' }
                : undefined,
            onQuickAction: item ? () => session.choose(item) : undefined,
            children: item
              ? (close) => (
                  <>
                    {reason ? (
                      <p className="text-ink-secondary">{reason}</p>
                    ) : null}
                    <Button
                      disabled={session.pickerLocked || unavailable}
                      onClick={() => {
                        session.choose(item);
                        close();
                      }}
                    >
                      放入一本
                    </Button>
                  </>
                )
              : undefined,
          };
        }}
      />
    </CraftInventoryPanel>
  );
}

export function EnlightenmentRoom({ ownerId }: { ownerId: string }) {
  const session = useEnlightenmentSession(ownerId);
  const [drawer, setDrawer] = useState<'bag' | 'confirm'>();
  const [revealedRequest, setRevealedRequest] = useState('');
  const result = session.result;
  const revealed = !!result && revealedRequest === result.requestId;
  const manual = result?.jadeDefinitionId
    ? CHARACTER_MANUALS_V1.find(
        (m) => `jade.${m.id}` === result.jadeDefinitionId,
      )
    : undefined;
  function openBag() {
    if (window.matchMedia('(max-width: 767px)').matches) setDrawer('bag');
    else document.getElementById('enlightenment-materials')?.focus();
  }
  return (
    <GameSceneFrame variant="workflow">
      <div className="space-y-5 text-sm">
        <div className="flex items-start justify-between gap-3">
          <p className="text-ink-secondary leading-6">
            卷帙静陈，灵气微动。择几卷典籍，静心参悟其中法理。
          </p>
          <ButtonLink href="/game/enlightenment/codex" className="shrink-0">
            功法图鉴
          </ButtonLink>
        </div>
        {session.error ? (
          <p role="alert" className="text-crimson">
            {session.error}{' '}
            <Button disabled={session.pending} onClick={session.reload}>
              重新核对
            </Button>
          </p>
        ) : null}
        {session.unresolved && !session.pending ? (
          <div role="status" className="space-y-2">
            <p>有一次参悟尚待核对，请先确认本次结果。</p>
            <Button
              disabled={session.pending}
              onClick={() => void session.submit()}
            >
              核对本次结果
            </Button>
          </div>
        ) : null}
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <section className="min-w-0">
            <div
              className="relative mx-auto aspect-square w-full max-w-lg"
              aria-label="四格典籍参悟台"
            >
              <div
                className={cn(
                  'pointer-events-none absolute inset-[8%] h-[84%] w-[84%] select-none',
                  session.pending && 'motion-safe:animate-pulse',
                )}
              >
                <GameImage
                  src={`/assets/manuals/cultivator-${session.view?.gender === '女' ? 'female' : 'male'}-meditation.webp`}
                  alt="静坐参悟的修士"
                  width={960}
                  height={960}
                  draggable={false}
                  className="size-full object-contain"
                />
              </div>
              {positions.map((position, index) => {
                const id = session.slots[index];
                const item = id ? session.byId.get(id) : undefined;
                return (
                  <div
                    key={index}
                    className={cn(
                      'absolute w-[23%] -translate-x-1/2 -translate-y-1/2',
                      position,
                    )}
                  >
                    <ItemSlot
                      item={item ? { ...item, quantity: 1 } : undefined}
                      className="w-full"
                      emptyLabel="放入典籍"
                      emptyIcon="＋"
                      disabled={session.locked}
                      onQuickAction={() =>
                        item ? session.remove(index) : openBag()
                      }
                      quickOnTouch
                    >
                      {item
                        ? (close) => (
                            <Button
                              disabled={session.locked}
                              onClick={() => {
                                session.remove(index);
                                close();
                              }}
                            >
                              移出典籍
                            </Button>
                          )
                        : undefined}
                    </ItemSlot>
                  </div>
                );
              })}
              {result ? (
                <div className="absolute inset-x-[29%] top-[40%] text-center">
                  <div
                    onAnimationEnd={(event) => {
                      if (event.target === event.currentTarget)
                        setRevealedRequest(result.requestId);
                    }}
                    className={cn(
                      'bg-paper/95 rounded px-3 py-4',
                      !revealed &&
                        'animate-[forge-reveal_1100ms_ease-out_both] motion-reduce:[animation-duration:1ms]',
                    )}
                  >
                    {manual ? (
                      <ItemSlot
                        item={{
                          definitionId: result.jadeDefinitionId!,
                          name: manual.name,
                          quantity: 1,
                          instanceData: null,
                        }}
                        disabled={!revealed}
                        className="w-full"
                        quantityLabel="奖励"
                      />
                    ) : (
                      <>
                        <GameIcon value="📜" className="mx-auto text-3xl" />
                        <p className="mt-2 text-xs">义理未通</p>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
            {result ? (
              <div className="space-y-3 text-center" aria-live="polite">
                {revealed ? (
                  <>
                    <p>
                      {manual
                        ? `悟得《${manual.name}》`
                        : '诸般义理尚未贯通，本次未能悟得功法。'}
                    </p>
                    {manual ? (
                      <p className="text-ink-secondary text-xs">
                        {isAdvancedManual(manual)
                          ? '高阶功法'
                          : `${manual.realm}基础功法`}{' '}
                        · 玉简已收入储物袋
                      </p>
                    ) : null}
                    <p className="text-ink-secondary text-xs">
                      本次消耗{' '}
                      <span className="font-mono">{result.cost.qi}</span>{' '}
                      天地灵气 ·{' '}
                      <span className="font-mono">{result.cost.insight}</span>{' '}
                      道心感悟
                    </p>
                    <Button
                      variant="primary"
                      onClick={session.continueEnlightenment}
                    >
                      继续参悟
                    </Button>
                  </>
                ) : (
                  <>
                    <p>卷中文字渐入心间……</p>
                    <Button
                      onClick={() => setRevealedRequest(result.requestId)}
                    >
                      查看结果
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p>
                    {session.preview ? (
                      <>
                        成功率{' '}
                        <span className="font-mono">
                          {formatRatioPercent(session.preview.successChance)}
                        </span>
                        {session.preview.successChance === 1
                          ? ' · 必定有所领悟'
                          : null}
                      </>
                    ) : (
                      '每本典籍增加 25% 成功率'
                    )}
                  </p>
                  <Button
                    className="md:hidden"
                    disabled={session.locked}
                    onClick={openBag}
                  >
                    选择典籍
                  </Button>
                </div>
                <Probabilities session={session} />
                <footer className="border-ink/10 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                  <div className="space-y-1 text-xs">
                    {session.preview ? (
                      <>
                        <p>
                          <span className="font-mono">
                            {session.preview.cost.qi}
                          </span>{' '}
                          天地灵气 ·{' '}
                          <span className="font-mono">
                            {session.preview.cost.insight}
                          </span>{' '}
                          道心感悟
                        </p>
                        {session.preview.cost.insight !==
                        session.preview.cost.baseInsight ? (
                          <p className="text-ink-secondary">
                            命格减免前：
                            <span className="font-mono">
                              {session.preview.cost.baseInsight}
                            </span>{' '}
                            感悟
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p>选择典籍后确定消耗</p>
                    )}
                    <p className="text-ink-secondary" role="status">
                      {session.pending ? '正在静心参悟……' : session.problem}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    loading={session.pending}
                    loadingLabel="参悟中……"
                    disabled={session.locked || !!session.problem}
                    onClick={() => setDrawer('confirm')}
                  >
                    开始参悟
                  </Button>
                </footer>
              </div>
            )}
          </section>
          <aside
            id="enlightenment-materials"
            tabIndex={-1}
            className="border-ink/10 hidden min-w-0 border-l pl-5 focus-visible:outline-none md:block"
          >
            <MaterialPicker session={session} />
          </aside>
        </div>
        <Disclosure className="border-ink/10 border-t pt-3 text-xs leading-6">
          <DisclosureSummary>参悟之理</DisclosureSummary>
          <div className="text-ink-secondary mt-3 space-y-2">
            <p>
              选入一至四本功法典籍，静心参悟。典籍越多，领悟越有把握；放满四本，必能悟得一门功法。品质越高，越有机会领悟高深功法。
            </p>
            <p>
              参悟会消耗所选典籍、天地灵气与道心感悟，即使未有所悟也不返还。所得功法会凝录为玉简收入储物袋。玉简都要达到对应境界才能修习；高阶功法学会后，可放入任一已开放的高阶位。
            </p>
          </div>
        </Disclosure>
        <Drawer.Root
          open={drawer === 'bag'}
          onOpenChange={(open) => {
            if (!open) (() => setDrawer(undefined))();
          }}
        >
          <Drawer.Surface
            layout="workspace"
            title="选择功法典籍"
            size="md"
            footer={
              <Button variant="primary" onClick={() => setDrawer(undefined)}>
                选好了
              </Button>
            }
          >
            <MaterialPicker session={session} />
          </Drawer.Surface>
        </Drawer.Root>
        <AlertDialog.Root
          open={drawer === 'confirm'}
          onOpenChange={(open) => {
            if (!open) (() => setDrawer(undefined))();
          }}
        >
          <AlertDialog.Surface
            title="确认参悟"
            footer={
              <DialogActions>
                <Button
                  variant="secondary"
                  onClick={() => setDrawer(undefined)}
                >
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={session.locked || !!session.problem}
                  onClick={() => {
                    setDrawer(undefined);
                    void session.submit();
                  }}
                >
                  确认参悟
                </Button>
              </DialogActions>
            }
          >
            <div className="space-y-4">
              {Array.from(session.quantities, ([id, quantity]) => (
                <p key={id}>
                  {session.byId.get(id)?.name} ×
                  <span className="font-mono">{quantity}</span>
                </p>
              ))}
              <Probabilities session={session} />
              {session.preview ? (
                <div className="space-y-1">
                  <p>
                    天地灵气{' '}
                    <span className="font-mono">{session.preview.cost.qi}</span>
                  </p>
                  <p>
                    道心感悟{' '}
                    <span className="font-mono">
                      {session.preview.cost.insight}
                    </span>
                  </p>
                </div>
              ) : null}
              <p className="text-crimson">
                本次典籍及费用均会消耗，未能悟得功法也不返还。
              </p>
              {session.problem ? <p role="alert">{session.problem}</p> : null}
            </div>
          </AlertDialog.Surface>
        </AlertDialog.Root>
      </div>
    </GameSceneFrame>
  );
}
