import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Input } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';

import type { SponsorshipSubscriptionSummary } from '@daoyou/contracts/sponsorship';
import {
  SPONSORSHIP_TIER_IDS,
  SPONSORSHIP_TIER_META,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import { useEffect, useState } from 'react';
import { sponsorshipRequest } from './sponsorshipAdmin';

export function ManualPanel({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<'transfer' | 'grant' | null>(
    null,
  );
  const [confirmationError, setConfirmationError] = useState('');

  const closeConfirmation = () => {
    setConfirmation(null);
    setConfirmationError('');
  };

  const [subscriptions, setSubscriptions] = useState<
    SponsorshipSubscriptionSummary[]
  >([]);
  const [subscriptionId, setSubscriptionId] = useState('');
  const [cultivatorId, setCultivatorId] = useState('');
  const [grantCultivatorId, setGrantCultivatorId] = useState('');
  const [tier, setTier] = useState<SponsorshipTierId>('faint_light');
  const [supportedAt, setSupportedAt] = useState('');
  const [publicListing, setPublicListing] = useState(true);
  const [sendMail, setSendMail] = useState(true);

  const selectedSubscription = subscriptions.find(
    (term) => term.id === subscriptionId,
  );
  useEffect(() => {
    let cancelled = false;
    void sponsorshipRequest<SponsorshipSubscriptionSummary[]>(
      '/api/admin/sponsorship/subscriptions',
    )
      .then((rows) => {
        if (!cancelled) setSubscriptions(rows);
      })
      .catch((error) => {
        if (!cancelled)
          onNotice(error instanceof Error ? error.message : '订阅读取失败');
      });
    return () => {
      cancelled = true;
    };
  }, [onNotice]);

  const sync = async () => {
    setBusy(true);
    try {
      const result = await sponsorshipRequest<{
        updated: number;
        skipped: number;
      }>('/api/admin/sponsorship/subscription-sync', { method: 'POST' });
      setSubscriptions(
        await sponsorshipRequest<SponsorshipSubscriptionSummary[]>(
          '/api/admin/sponsorship/subscriptions',
        ),
      );
      onNotice(
        `订阅期限已同步：更新 ${result.updated}，跳过 ${result.skipped}`,
      );
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '同步失败');
    } finally {
      setBusy(false);
    }
  };

  const transfer = async () => {
    if (busy || !selectedSubscription) return;
    let transferred = false;
    setConfirmationError('');
    setBusy(true);
    try {
      await sponsorshipRequest(
        `/api/admin/sponsorship/subscriptions/${selectedSubscription.id}/transfer`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            expectedCultivatorId: selectedSubscription.cultivatorId,
            cultivatorId: cultivatorId.trim(),
          }),
        },
      );
      transferred = true;
      setCultivatorId('');
      closeConfirmation();
      setSubscriptions(
        await sponsorshipRequest<SponsorshipSubscriptionSummary[]>(
          '/api/admin/sponsorship/subscriptions',
        ),
      );
      onNotice('订阅受益角色已转移，历史订单与功德记录保留原归属');
    } catch (error) {
      const message = error instanceof Error ? error.message : '转移失败';
      if (!transferred) setConfirmationError(message);
      onNotice(transferred ? `订阅已转移，刷新订阅失败：${message}` : message);
    } finally {
      setBusy(false);
    }
  };

  const grant = async () => {
    if (busy) return;
    setConfirmationError('');
    setBusy(true);
    try {
      await sponsorshipRequest('/api/admin/sponsorship/manual-grants', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          cultivatorId: grantCultivatorId.trim(),
          tier,
          supportedAt: supportedAt
            ? new Date(supportedAt).toISOString()
            : undefined,
          publicListing,
          sendMail,
        }),
      });
      closeConfirmation();
      setGrantCultivatorId('');
      setSupportedAt('');
      onNotice('历史功德已补记');
    } catch (error) {
      const message = error instanceof Error ? error.message : '补记失败';
      setConfirmationError(message);
      onNotice(message);
    } finally {
      setBusy(false);
    }
  };

  const transferring = confirmation === 'transfer';

  return (
    <div className="divide-ink/10 divide-y">
      <section className="pb-6">
        <h3 className="text-lg">同步订阅期限</h3>
        <p className="text-ink-secondary mt-1 max-w-xl text-sm">
          按已履约、且不早于自动处理起点的订阅订单，向爱发电核对到期时间。
        </p>
        <Button
          className="mt-3"
          variant="primary"
          disabled={busy}
          onClick={() => void sync()}
        >
          开始同步
        </Button>
      </section>
      <section className="py-6">
        <h3 className="text-lg">转移订阅受益角色</h3>
        <p className="text-ink-secondary mt-1 max-w-xl text-sm">
          每笔订单按下单或认领角色发放功德。订阅续费保留原受益角色，需换人时在此单独转移。
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
          <label className="text-sm">
            订阅权益（最近更新的 200 条）
            <SelectField
              containerClassName="mt-1"
              value={subscriptionId}
              disabled={busy}
              onValueChange={(nextValue) => setSubscriptionId(nextValue)}
            >
              <SelectOption value="">请选择订阅</SelectOption>
              {subscriptions.map((term) => (
                <SelectOption key={term.id} value={term.id}>
                  {term.name} · {term.cultivatorName ?? '未分配'} ·{' '}
                  {term.providerUserId}
                </SelectOption>
              ))}
            </SelectField>
          </label>
          <label className="text-sm">
            目标角色 ID
            <div className="mt-1">
              <Input
                value={cultivatorId}
                disabled={busy}
                onValueChange={(nextValue) => setCultivatorId(nextValue)}
              />
            </div>
          </label>
          <Button
            variant="primary"
            disabled={busy || !selectedSubscription || !cultivatorId.trim()}
            onClick={() => setConfirmation('transfer')}
          >
            转移订阅
          </Button>
        </div>
      </section>
      <section className="pt-6">
        <h3 className="text-lg">补记历史功德</h3>
        <p className="text-ink-secondary mt-1 max-w-xl text-sm">
          用于自动处理起点之前的订单。只写功德簿。
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            角色 ID
            <div className="mt-1 w-72 max-w-full">
              <Input
                value={grantCultivatorId}
                disabled={busy}
                onValueChange={(nextValue) => setGrantCultivatorId(nextValue)}
              />
            </div>
          </label>
          <label className="text-sm">
            档位
            <SelectField
              containerClassName="mt-1"
              value={tier}
              disabled={busy}
              onValueChange={(nextValue) =>
                setTier(nextValue as SponsorshipTierId)
              }
            >
              {SPONSORSHIP_TIER_IDS.map((item) => (
                <SelectOption key={item} value={item}>
                  {SPONSORSHIP_TIER_META[item].name}
                </SelectOption>
              ))}
            </SelectField>
          </label>
          <label className="text-sm">
            支持时间
            <div className="mt-1">
              <Input
                type="datetime-local"
                value={supportedAt}
                disabled={busy}
                onValueChange={(nextValue) => setSupportedAt(nextValue)}
              />
            </div>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Checkbox
              checked={publicListing}
              disabled={busy}
              onCheckedChange={(checked) => setPublicListing(checked)}
            />
            公开留名
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Checkbox
              checked={sendMail}
              disabled={busy}
              onCheckedChange={(checked) => setSendMail(checked)}
            />
            寄送谢信
          </label>
          <Button
            variant="primary"
            disabled={busy || !grantCultivatorId.trim()}
            onClick={() => setConfirmation('grant')}
          >
            补记
          </Button>
        </div>
      </section>
      <AlertDialog.Root
        open={confirmation !== null}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) closeConfirmation();
        }}
      >
        <AlertDialog.Surface
          title={transferring ? '转移订阅受益角色' : '补记历史功德'}
          footer={
            <>
              {confirmationError && (
                <p role="alert" className="text-crimson mb-2 text-sm">
                  {confirmationError}
                </p>
              )}
              <DialogActions>
                <AlertDialog.Close render={<Button variant="secondary" />}>
                  取消
                </AlertDialog.Close>
                <Button
                  variant="primary"
                  loading={busy}
                  onClick={() => void (transferring ? transfer() : grant())}
                >
                  {transferring ? '确认转移' : '确认补记'}
                </Button>
              </DialogActions>
            </>
          }
        >
          {transferring ? (
            <p>
              将「{selectedSubscription?.name}」从
              {selectedSubscription?.cultivatorName ??
                '未分配角色'}转移到角色 {cultivatorId.trim()}
              。历史功德不迁移，当日已发物资不重复发放。
            </p>
          ) : (
            <p>
              向角色 {grantCultivatorId.trim()} 补记一笔「
              {SPONSORSHIP_TIER_META[tier].name}」历史功德。
              {publicListing ? '公开留名' : '不公开留名'}，
              {sendMail ? '寄送谢信' : '不寄送谢信'}。
            </p>
          )}
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </div>
  );
}
