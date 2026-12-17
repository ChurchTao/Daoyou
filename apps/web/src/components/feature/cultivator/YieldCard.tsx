import { Badge, TierBadge } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  Dialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Toast } from '@app/components/design-system/toast';

import { SpiritStones } from '@app/components/ui/SpiritStones';
import { postEvents } from '@app/lib/api/postEvents';
import {
  hasPendingCommandRequest,
  pendingCommandRequest,
} from '@app/lib/pendingCommandRequest';
import { consumeResourceChanges } from '@app/lib/resources/mutations';
import { usePlayerSession } from '@app/lib/resources/player';
import { getGameConceptInfo } from '@daoyou/game-content/presentation/concepts';
import { GeneratedMaterial } from '@daoyou/game-domain/materials/generation';
import { useEffect, useState, type ReactNode } from 'react';

interface YieldCardProps {
  cultivator: { last_yield_at?: string };
  onOk?: () => void;
  /** 换一种写法来触发领取。给了就不画卡片。 */
  trigger?: (state: {
    hours: number;
    retry: boolean;
    claiming: boolean;
    claim: () => void;
  }) => ReactNode;
}

export function YieldCard({ cultivator, onOk, trigger }: YieldCardProps) {
  const { add: addToast } = Toast.useToastManager();
  const owner = usePlayerSession().data?.activeCultivator?.id;
  const [now, setNow] = useState(Date.now);
  const lastYield = Date.parse(cultivator.last_yield_at ?? '');
  const timeSinceYield = Number.isFinite(lastYield)
    ? Math.min(24, Math.max(0, Math.floor((now - lastYield) / 3_600_000)))
    : 0;
  const [yieldResult, setYieldResult] = useState<{
    amount: number;
    hours: number;
    story: string;
    materials?: GeneratedMaterial[];
    expGain?: number;
    insightGain?: number;
    rewardCount?: number; // 物品总数（邮件异步送达）
  } | null>(null);

  const [claiming, setClaiming] = useState(false);

  // 历练相关
  const handleClaimYield = async () => {
    if (!cultivator || !owner) return;
    const pending = pendingCommandRequest(owner, 'yield');
    setClaiming(true);

    try {
      let currentStory = '';
      for await (const data of postEvents<{
        type: 'result' | 'chunk' | 'state' | 'error';
        data?: {
          amount: number;
          hours: number;
          materials?: GeneratedMaterial[];
          expGain?: number;
          insightGain?: number;
          rewardCount?: number;
        };
        text?: string;
        state?: Parameters<typeof consumeResourceChanges>[0];
        error?: string;
      }>('/api/stream/cultivator/yield', { requestId: pending.requestId })) {
        if (data.type === 'result' && data.data) {
          pending.complete();
          setYieldResult(() => ({
            amount: data.data?.amount ?? 0,
            hours: data.data?.hours ?? 0,
            materials: data.data?.materials,
            expGain: data.data?.expGain,
            insightGain: data.data?.insightGain,
            rewardCount: data.data?.rewardCount,
            story: currentStory || '',
          }));
        } else if (data.type === 'chunk' && data.text) {
          currentStory += data.text;
          setYieldResult((prev) =>
            prev ? { ...prev, story: currentStory } : null,
          );
        } else if (data.type === 'state' && data.state) {
          consumeResourceChanges(data.state);
        } else if (data.type === 'error') {
          addToast({ title: data.error ?? '领取失败', type: 'danger' });
        }
      }
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '领取失败',
        type: 'danger',
      });
      setYieldResult(null); // Close modal on error
    } finally {
      setClaiming(false);
    }
  };

  const handleCloseYieldModal = () => {
    setYieldResult(null);
    onOk?.();
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const pendingYield = owner ? hasPendingCommandRequest(owner, 'yield') : false;
  const [confirming, setConfirming] = useState(false);
  const requestClaim = () => {
    if (Date.now() - lastYield < 6 * 3_600_000) {
      setConfirming(true);
      return;
    }
    void handleClaimYield();
  };
  const actionButton = (
    <Button
      variant={timeSinceYield >= 1 ? 'primary' : 'secondary'}
      disabled={timeSinceYield < 1 && !pendingYield}
      loading={claiming}
      loadingLabel="结算中……"
      onClick={requestClaim}
      className="min-w-20"
    >
      {pendingYield ? '重试领取' : timeSinceYield < 1 ? '历练中' : '领取'}
    </Button>
  );
  const spiritStonesInfo = getGameConceptInfo('spirit_stones');
  const cultivationInfo = getGameConceptInfo('cultivation_exp');
  const insightInfo = getGameConceptInfo('comprehension_insight');

  return (
    <>
      {trigger ? (
        trigger({
          hours: timeSinceYield,
          retry: pendingYield,
          claiming,
          claim: requestClaim,
        })
      ) : (
        <div className="border-ink/20 dark:bg-paper-2 relative mb-6 overflow-hidden border bg-white/70 p-4">
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <div className="text-ink-primary flex items-center gap-1 text-lg font-bold">
                <span>🗺️ 历练收益</span>
                {timeSinceYield >= 24 && <Badge tone="bad">已满</Badge>}
              </div>
              <div className="text-ink-secondary text-sm">
                已历练{' '}
                <span className="text-ink-primary font-bold">
                  {timeSinceYield}
                </span>{' '}
                小时
                <span className="opacity-60"> (上限24h)</span>
              </div>
            </div>
            {actionButton}
          </div>
        </div>
      )}

      <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
        <AlertDialog.Surface
          title="现在领取历练收益？"
          description="本次历练尚未满 6 小时，领取后将重新计时。"
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                继续历练
              </AlertDialog.Close>
              <Button
                variant="primary"
                disabled={claiming}
                onClick={() => {
                  setConfirming(false);
                  void handleClaimYield();
                }}
              >
                确认领取
              </Button>
            </DialogActions>
          }
        />
      </AlertDialog.Root>

      <Dialog.Root
        open={!!yieldResult}
        onOpenChange={(open) => {
          if (!open) handleCloseYieldModal();
        }}
      >
        <Dialog.Surface title="外出历练收益">
          {yieldResult && (
            <p className="text-ink-secondary mb-4 text-center text-sm">
              本次结算{' '}
              <b className="font-mono">
                {Number(yieldResult.hours.toFixed(1))}
              </b>{' '}
              小时
            </p>
          )}
          {yieldResult?.story && (
            <div className="text-ink bg-ink/5 border-ink/10 mb-6 max-w-none border border-dashed p-4 text-sm leading-relaxed whitespace-pre-line">
              {yieldResult.story}
            </div>
          )}

          <div className="mb-4 flex items-center justify-center gap-2">
            <span className="text-ink-secondary">
              获得{spiritStonesInfo.label}：
            </span>
            <span className="flex items-center gap-1 text-2xl font-bold">
              {yieldResult && <SpiritStones amount={yieldResult.amount} />}
            </span>
          </div>

          {yieldResult?.expGain && (
            <div className="mb-4 flex items-center justify-center gap-2">
              <span className="text-ink-secondary">修为精进：</span>
              <span className="text-teal text-2xl font-bold">
                {cultivationInfo.icon} {yieldResult.expGain}
              </span>
            </div>
          )}

          {yieldResult?.insightGain && (
            <div className="mb-4 flex items-center justify-center gap-2">
              <span className="text-ink-secondary">{insightInfo.label}：</span>
              <span className="text-wood text-2xl font-bold">
                {insightInfo.icon} {yieldResult.insightGain}
              </span>
            </div>
          )}

          {yieldResult?.materials && yieldResult.materials.length > 0 && (
            <div className="mb-6">
              <p className="text-ink mb-2 text-sm font-bold">天材地宝：</p>
              <div className="flex flex-wrap gap-2">
                {yieldResult.materials.map(
                  (m: GeneratedMaterial, idx: number) => (
                    <TierBadge key={idx} tier={m.rank}>
                      {`${m.name} x ${m.quantity}`}
                    </TierBadge>
                  ),
                )}
              </div>
            </div>
          )}

          {yieldResult?.rewardCount &&
            yieldResult.rewardCount > 0 &&
            (!yieldResult.materials || yieldResult.materials.length === 0) && (
              <div className="border-crimson/30 bg-bgpaper mb-6 border border-dashed p-3 text-center">
                <p className="text-ink-secondary text-sm">
                  另有{' '}
                  <span className="text-crimson font-bold">
                    {yieldResult.rewardCount}
                  </span>{' '}
                  件历练所得正在运送中，稍后将通过传音玉简（邮件）送达。
                </p>
              </div>
            )}
        </Dialog.Surface>
      </Dialog.Root>
    </>
  );
}
