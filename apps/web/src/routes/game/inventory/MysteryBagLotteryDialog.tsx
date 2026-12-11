import { Button } from '@app/components/design-system/button';
import { Dialog } from '@app/components/design-system/dialog';
import { Toast } from '@app/components/design-system/toast';
import { mutationBody } from '@app/components/feature/combat-v6/request';
import { resolveItemPresentation } from '@app/components/feature/items/presentation/registry';
import { LotteryGrid } from '@app/components/feature/lottery/LotteryGrid';
import {
  fillLotteryGrid,
  lotteryCellCount,
  lotteryScanDelay,
  lotteryStopDelays,
} from '@app/components/feature/lottery/lotteryBoard';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
import { useInventoryBag } from '@app/lib/resources/bag';
import { consumeResourceMutation } from '@app/lib/resources/mutations';
import type {
  InventoryAction,
  OpenMysteryBagResult,
} from '@daoyou/contracts/inventory';
import type { findMysteryBag } from '@daoyou/game-content/items/mystery-bags';
import { formatFullGameNumber } from '@daoyou/game-rules/presentation/numbers';
import { useCallback, useEffect, useRef, useState } from 'react';
import { mysteryBagLandingIndex, mysteryBagPrizes } from './mysteryBagPrizes';

type OpenBagAction = Extract<InventoryAction, { action: 'open_mystery_bag' }>;
type BagDefinition = NonNullable<ReturnType<typeof findMysteryBag>>;
type Reveal = { reward: OpenMysteryBagResult; index: number };

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

export function MysteryBagLotteryDialog({
  bag,
  itemId,
  onClose,
}: {
  bag: BagDefinition;
  itemId: string;
  onClose: () => void;
}) {
  const inventory = useInventoryBag();
  const stack = inventory.data?.items.find(
    (item) => item.id === itemId && item.definitionId === bag.id,
  );
  const { add: addToast } = Toast.useToastManager();
  const [grid] = useState(() =>
    fillLotteryGrid(mysteryBagPrizes(bag.id), itemId),
  );
  const [retry, setRetry] = useState<OpenBagAction>();
  const [openedRevision, setOpenedRevision] = useState<number>();
  const [spinning, setSpinning] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [revealing, setRevealing] = useState<Reveal>();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [winningIndex, setWinningIndex] = useState<number | null>(null);
  const scanPosition = useRef(0);
  const busy = useRef(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { summary } = resolveItemPresentation({
    definitionId: bag.id,
    name: bag.name,
    quantity: 1,
    instanceData: null,
  });
  const awaitingBag = !!stack && stack.revision === openedRevision;
  const remaining = Math.max(0, (stack?.quantity ?? 0) - Number(awaitingBag));
  const pending = requesting || !!revealing;

  const finish = useCallback(
    (reward: OpenMysteryBagResult, index: number | null) => {
      const description =
        reward.destination === 'storage'
          ? '已放入洞府储藏室'
          : reward.destination === 'bag_and_storage'
            ? '部分已放入洞府储藏室'
            : undefined;
      addToast({
        title: `获得 ${reward.name} × ${formatFullGameNumber(reward.quantity)}`,
        description,
        type: 'success',
      });
      setActiveIndex(null);
      setWinningIndex(index);
      setRevealing(undefined);
      busy.current = false;
    },
    [addToast],
  );

  const advanceScan = useCallback(() => {
    scanPosition.current = (scanPosition.current + 1) % lotteryCellCount;
    setActiveIndex(scanPosition.current);
  }, []);

  useEffect(() => {
    if (!spinning || window.matchMedia(reducedMotionQuery).matches) return;
    const timer = window.setInterval(advanceScan, lotteryScanDelay);
    return () => window.clearInterval(timer);
  }, [advanceScan, spinning]);

  useEffect(() => {
    if (!revealing) return;
    const delays = lotteryStopDelays(scanPosition.current, revealing.index);
    let step = 0;
    const advance = () => {
      step++;
      if (step === delays.length) {
        finish(revealing.reward, revealing.index);
        return;
      }
      advanceScan();
      timer = window.setTimeout(advance, delays[step]);
    };
    let timer = window.setTimeout(advance, delays[0]);
    return () => window.clearTimeout(timer);
  }, [advanceScan, finish, revealing]);

  function startScan() {
    scanPosition.current = 0;
    setActiveIndex(window.matchMedia(reducedMotionQuery).matches ? null : 0);
    setWinningIndex(null);
    setSpinning(true);
  }

  async function stopAndOpen() {
    if (busy.current) return;
    const action =
      retry ??
      (stack && !awaitingBag && !inventory.isRefreshing && !inventory.error
        ? ({
            action: 'open_mystery_bag',
            id: stack.id,
            revision: stack.revision,
            requestId: crypto.randomUUID(),
          } as const)
        : undefined);
    if (!action) {
      setSpinning(false);
      setActiveIndex(null);
      if (inventory.error) void inventory.reload();
      return;
    }
    busy.current = true;
    setRequesting(true);
    if (retry) startScan();
    let response: Response | undefined;
    try {
      response = await apiFetch('/api/combat-v6/inventory', {
        ...mutationBody(action),
        signal: AbortSignal.timeout(15_000),
      });
      const reward =
        await consumeResourceMutation<OpenMysteryBagResult>(response);
      if (retry) inventory.invalidate();
      setRetry(undefined);
      setOpenedRevision(action.revision);
      const index = mysteryBagLandingIndex(grid, reward);
      if (index === null || window.matchMedia(reducedMotionQuery).matches) {
        finish(reward, index);
      } else {
        setRevealing({ reward, index });
      }
    } catch (error) {
      const rejected =
        response &&
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429;
      setRetry(rejected ? undefined : action);
      setActiveIndex(null);
      inventory.invalidate();
      addToast({
        title:
          rejected && error instanceof Error
            ? error.message
            : '暂未收到开袋结果',
        description: rejected ? undefined : '可用「重试开袋」继续同一次操作。',
        type: 'danger',
      });
      busy.current = false;
    } finally {
      setSpinning(false);
      setRequesting(false);
    }
  }

  const refreshing = inventory.loading || inventory.isRefreshing || awaitingBag;
  let primaryLabel = '打开 1 袋';
  if (requesting) primaryLabel = '正在开袋…';
  else if (revealing) primaryLabel = '正在揭晓…';
  else if (spinning) primaryLabel = '停止';
  else if (retry) primaryLabel = '重试开袋';
  else if (inventory.error) primaryLabel = '刷新随身物品';
  else if (remaining === 0 && !refreshing) primaryLabel = '已开完';

  return (
    <Dialog.Root
      open
      onOpenChange={(open, event) => {
        if (open) return;
        if (busy.current) event.cancel();
        else onClose();
      }}
    >
      <Dialog.Surface
        title={
          <span className="flex items-center gap-2">
            <GameIcon value={summary.icon} />
            {bag.bagType}神秘储物袋
          </span>
        }
        className="max-w-lg"
        initialFocus={closeButton}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="text-ink-secondary text-sm">
              持有{' '}
              <span className="text-ink font-mono font-semibold tracking-tight">
                {remaining}
              </span>{' '}
              袋
            </span>
            <div className="flex items-center gap-2">
              <Dialog.Close
                ref={closeButton}
                render={<Button variant="secondary" disabled={pending} />}
              >
                关闭
              </Dialog.Close>
              <Button
                variant="primary"
                disabled={
                  pending ||
                  (!spinning &&
                    !retry &&
                    !inventory.error &&
                    (refreshing || remaining === 0))
                }
                onClick={(event) => {
                  if (event.detail > 1 || busy.current) return;
                  if (spinning || retry) void stopAndOpen();
                  else if (inventory.error) void inventory.reload();
                  else startScan();
                }}
              >
                {primaryLabel}
              </Button>
            </div>
          </div>
        }
      >
        <LotteryGrid
          tiles={grid}
          activeIndex={activeIndex}
          winningIndex={winningIndex}
        />
      </Dialog.Surface>
    </Dialog.Root>
  );
}
