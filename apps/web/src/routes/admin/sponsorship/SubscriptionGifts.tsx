import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import type {
  SubscriptionGift,
  SubscriptionGiftOverview,
} from '@daoyou/contracts/sponsorship';
import { applySubscriptionDays } from '@daoyou/game-rules/sponsorship';
import { useState } from 'react';
import { sponsorshipRequest } from './sponsorshipAdmin';

const endpoint = '/api/admin/sponsorship/subscription-gifts';
const format = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
  });
type GiftRow = SubscriptionGiftOverview['gifts'][number];

export function SubscriptionGifts({ onChange }: { onChange: () => void }) {
  const [id, setId] = useState('');
  const [role, setRole] = useState<SubscriptionGiftOverview>();
  const [planId, setPlanId] = useState('');
  const [days, setDays] = useState('7');
  const [reason, setReason] = useState('');
  const [sendMail, setMail] = useState(true);
  const [pending, setPending] = useState<SubscriptionGift | GiftRow>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const plan = role?.plans.find((p) => p.id === planId);
  const valid =
    Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 3650;
  const current =
    plan?.endsAt === null
      ? '永久有效'
      : plan?.endsAt
        ? format(plan.endsAt) + ' 到期'
        : '尚未开通';
  const load = async () => {
    const data = await sponsorshipRequest<SubscriptionGiftOverview>(
      endpoint + '/' + encodeURIComponent(id.trim()),
    );
    setRole(data);
    setPlanId(
      data.plans.find((p) => p.id === planId)?.id ?? data.plans[0]?.id ?? '',
    );
  };
  const lookup = async () => {
    setBusy(true);
    setRole(undefined);
    setMessage('');
    setReason('');
    try {
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '查询失败');
    } finally {
      setBusy(false);
    }
  };
  const preview = () => {
    if (!role || !plan || plan.endsAt === null || !valid) return;
    const now = new Date();
    const period = applySubscriptionDays(
      plan.endsAt ? { startsAt: now, endsAt: new Date(plan.endsAt) } : null,
      now,
      Number(days),
    );
    setMessage('');
    setPending({
      giftId: crypto.randomUUID(),
      cultivatorId: role.cultivatorId,
      planId,
      days: Number(days),
      reason: reason.trim(),
      sendMail,
      expectedEndsAt: period.endsAt!.toISOString(),
    });
  };
  const confirm = async () => {
    if (!pending || busy || !role) return;
    const revoke = 'revokedAt' in pending;
    setBusy(true);
    setMessage('');
    try {
      const result = await sponsorshipRequest<{ endsAt: string | null }>(
        revoke ? endpoint + '/' + pending.giftId + '/revoke' : endpoint,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(
            revoke ? { cultivatorId: role.cultivatorId } : pending,
          ),
        },
      );
      setPending(undefined);
      setReason('');
      onChange();
      const success =
        (revoke ? '已撤销赠送' : '已发放订阅') +
        '，' +
        (result.endsAt
          ? '到期时间（北京时间）' + format(result.endsAt)
          : '永久有效');
      setMessage(success);
      try {
        await load();
      } catch {
        setRole(undefined);
        setMessage(success + '。刷新失败，请重新查询。');
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : '操作失败，请重新查询',
      );
    } finally {
      setBusy(false);
    }
  };
  const revoking = pending && 'revokedAt' in pending;
  return (
    <section className="space-y-3 pb-6 text-sm">
      <h3 className="text-lg">手动发放订阅</h3>
      <p className="text-ink-secondary">
        赠送只增加订阅期限，不增加功德或声望。同方案有效期顺延，新开从今天算起，每日物资不重复寄送。时间均为北京时间。
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <InputField
          label="受益角色 ID"
          containerClassName="w-80 max-w-full"
          value={id}
          disabled={busy}
          onValueChange={(v) => {
            setId(v);
            setRole(undefined);
            setMessage('');
          }}
        />
        <Button disabled={busy || !id.trim()} onClick={() => void lookup()}>
          查询角色
        </Button>
      </div>
      {message && !pending && <p role="status">{message}</p>}
      {role && (
        <>
          <p className="font-semibold">
            {role.name} ·{' '}
            {plan ? plan.name + ' · ' + current : '暂无已启用方案'}
          </p>
          {plan && (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <label>
                  订阅方案
                  <SelectField
                    containerClassName="mt-1"
                    value={planId}
                    onValueChange={setPlanId}
                    disabled={busy}
                  >
                    {role.plans.map((p) => (
                      <SelectOption key={p.id} value={p.id}>
                        {p.name}
                      </SelectOption>
                    ))}
                  </SelectField>
                </label>
                <InputField
                  label="发放天数（1–3650）"
                  type="number"
                  min={1}
                  max={3650}
                  value={days}
                  onValueChange={setDays}
                  disabled={busy}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {[7, 15, 31, 93].map((n) => (
                  <Button
                    key={n}
                    disabled={busy}
                    onClick={() => setDays(String(n))}
                  >
                    {n} 天
                  </Button>
                ))}
              </div>
              <InputField
                label="发放原因（仅后台可见）"
                maxLength={200}
                value={reason}
                disabled={busy}
                onValueChange={setReason}
              />
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={sendMail}
                    disabled={busy}
                    onCheckedChange={setMail}
                  />
                  寄送赠送通知
                </label>
                <Button
                  variant="primary"
                  disabled={
                    busy || !reason.trim() || !valid || plan.endsAt === null
                  }
                  onClick={preview}
                >
                  发放订阅
                </Button>
              </div>
            </>
          )}
          <h4 className="font-semibold">当前角色持有的订阅赠送记录</h4>
          {!role.gifts.length && <p>暂无赠送记录</p>}
          {role.gifts.map((g) => (
            <div
              key={g.giftId}
              className="border-ink/10 flex flex-wrap items-center justify-between gap-2 border-t pt-2"
            >
              <div className="min-w-0 wrap-anywhere">
                <p>
                  {g.planName} · {g.days} 天 · {format(g.effectiveAt)}
                </p>
                <p>{g.reason}</p>
                <p className="text-ink-secondary">操作人 {g.giftedBy}</p>
              </div>
              {g.revokedAt ? (
                <span>已撤销 · {format(g.revokedAt)}</span>
              ) : (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setMessage('');
                    setPending(g);
                  }}
                >
                  撤销赠送
                </Button>
              )}
            </div>
          ))}
        </>
      )}
      <AlertDialog.Root
        open={!!pending}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setPending(undefined);
        }}
      >
        <AlertDialog.Surface
          title={revoking ? '撤销赠送' : '确认发放订阅'}
          footer={
            <>
              {message && (
                <p role="alert" className="text-crimson">
                  {message}
                </p>
              )}
              <DialogActions>
                <AlertDialog.Close render={<Button variant="secondary" />}>
                  取消
                </AlertDialog.Close>
                <Button
                  variant="primary"
                  loading={busy}
                  onClick={() => void confirm()}
                >
                  {revoking ? '确认撤销' : '确认发放'}
                </Button>
              </DialogActions>
            </>
          }
        >
          {pending && (
            <div className="space-y-2 wrap-anywhere">
              <p>
                {role?.name} · {role?.cultivatorId}
              </p>
              <p>
                {revoking ? pending.planName : plan?.name} · {pending.days} 天 ·{' '}
                {pending.reason}
              </p>
              {revoking ? (
                <p>
                  将撤销 {format(pending.effectiveAt)}{' '}
                  的赠送，保留付费和其他赠送流水并重新计算期限。已发物资不追回。
                </p>
              ) : (
                <p>
                  当前{current}，发放后于北京时间{' '}
                  {format(pending.expectedEndsAt)} 到期。
                  {sendMail ? '寄送赠送通知。' : '不寄送赠送通知。'}
                </p>
              )}
            </div>
          )}
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </section>
  );
}
