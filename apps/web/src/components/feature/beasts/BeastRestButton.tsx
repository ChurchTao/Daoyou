import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Toast } from '@app/components/design-system/toast';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import type {
  BeastManagementView,
  BeastRecoveryRequest,
} from '@daoyou/contracts/beasts';
import type { SummonedBeast } from '@daoyou/game-domain/beasts';
import { useRef, useState } from 'react';
import { quoteBeastRest, restBeasts } from './beastRecovery';

export function BeastRestDialog({
  beasts,
  spiritStones,
  scope,
  onClose,
  onRest,
}: {
  beasts: SummonedBeast[];
  spiritStones: number;
  scope: BeastRecoveryRequest['scope'];
  onClose: () => void;
  onRest: (view: BeastManagementView) => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const { add: addToast } = Toast.useToastManager();
  const { beasts: needed, cost } = quoteBeastRest(beasts);
  const confirm = async () => {
    if (busy.current || cost <= 0 || cost > spiritStones) return;
    busy.current = true;
    setPending(true);
    try {
      const result = await restBeasts({
        requestId,
        scope,
        expectedCost: cost,
        beasts: needed,
      });
      onRest(result);
      onClose();
      addToast({ title: '休养完成', type: 'success' });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '休养未完成',
        type: 'warning',
      });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <AlertDialog.Root
      busy={pending}
      open={true}
      onOpenChange={(open) => {
        if (!open)
          (() => {
            if (!busy.current) onClose();
          })();
      }}
    >
      <AlertDialog.Surface
        title={scope === 'single' ? `休养 · ${beasts[0].name}` : '灵兽休养'}
        footer={
          <DialogActions>
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={!cost || cost > spiritStones}
              onClick={() => void confirm()}
            >
              确认休养
            </Button>
          </DialogActions>
        }
      >
        <div className="space-y-3">
          {needed.length ? (
            <p>
              将 <span className="font-mono">{needed.length}</span>{' '}
              只灵兽的气血和法力恢复至上限，需 <SpiritStones amount={cost} />。
            </p>
          ) : (
            <p>灵兽的气血和法力已满。</p>
          )}
          {cost > 0 && (
            <p>
              现有灵石 <SpiritStones amount={spiritStones} mode="compact" />
            </p>
          )}
        </div>
      </AlertDialog.Surface>
    </AlertDialog.Root>
  );
}

export function BeastRestButton({
  disabled,
  view,
  onRest,
}: {
  disabled?: boolean;
  view: BeastManagementView;
  onRest: (view: BeastManagementView) => void;
}) {
  const [quote, setQuote] = useState<BeastManagementView>();
  return (
    <>
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => setQuote(view)}
      >
        休养
      </Button>
      {quote && (
        <BeastRestDialog
          beasts={quote.beasts.filter(({ id }) =>
            quote.lineup.carriedBeastIds.includes(id),
          )}
          spiritStones={quote.spiritStones}
          scope="bag"
          onClose={() => setQuote(undefined)}
          onRest={onRest}
        />
      )}
    </>
  );
}
