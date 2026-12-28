import { Button } from '@app/components/design-system/button';
import { InputField } from '@app/components/design-system/input';

import {
  SPONSORSHIP_TIER_IDS,
  SPONSORSHIP_TIER_META,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import { useEffect, useState } from 'react';
import { SubscriptionPlansSection } from './SubscriptionPlansSection';
import {
  editableSubscriptionPlans,
  serializeSubscriptionPlans,
  type EditableSubscriptionPlan,
} from './SubscriptionPlansSection.helpers';
import { sponsorshipRequest, type SponsorshipConfig } from './sponsorshipAdmin';

export function PlansPanel({
  onNotice,
}: {
  onNotice: (message: string) => void;
}) {
  const [config, setConfig] = useState<SponsorshipConfig | null>(null);
  const [plans, setPlans] = useState<EditableSubscriptionPlan[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void sponsorshipRequest<SponsorshipConfig>('/api/admin/sponsorship/config')
      .then((next) => {
        setConfig(next);
        setPlans(editableSubscriptionPlans(next.subscriptionPlans));
      })
      .catch((error) =>
        onNotice(error instanceof Error ? error.message : '方案加载失败'),
      );
  }, [onNotice]);

  const save = async () => {
    if (!config) return;
    setBusy(true);
    try {
      await sponsorshipRequest('/api/admin/sponsorship/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tiers: config.tiers,
          subscriptionPlans: serializeSubscriptionPlans(plans),
        }),
      });
      const next = await sponsorshipRequest<SponsorshipConfig>(
        '/api/admin/sponsorship/config',
      );
      setConfig(next);
      setPlans(editableSubscriptionPlans(next.subscriptionPlans));
      onNotice('方案已保存');
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const updateTier = (
    tier: SponsorshipTierId,
    patch: Partial<SponsorshipConfig['tiers'][SponsorshipTierId]>,
  ) => {
    if (!config) return;
    setConfig({
      ...config,
      tiers: {
        ...config.tiers,
        [tier]: { ...config.tiers[tier], ...patch },
      },
    });
  };

  return (
    <div className="max-w-5xl space-y-8">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg">功德档位</h3>
            <p className="text-ink-secondary mt-1 max-w-xl text-sm">
              名称和主题固定。方案 ID 对应爱发电订阅，最低金额只用于没有方案 ID
              的自选订单。每月声望在订单履约时乘以订阅月数，直接计入角色。
            </p>
          </div>
          {config?.ordersAcceptedAfter && (
            <p className="text-ink-secondary text-xs">
              自动处理自{' '}
              {new Date(config.ordersAcceptedAfter).toLocaleString('zh-CN')}{' '}
              起。更早的订单只能手动补记。
            </p>
          )}
        </div>
        <div className="divide-ink/10 border-ink/15 mt-4 divide-y rounded-lg border px-4">
          {config &&
            SPONSORSHIP_TIER_IDS.map((tier) => (
              <div
                key={tier}
                className="grid grid-cols-2 items-center gap-3 py-3 md:grid-cols-[7rem_minmax(0,1fr)_9rem_8rem]"
              >
                <h4 className="font-semibold max-md:col-span-full">
                  {SPONSORSHIP_TIER_META[tier].name}
                </h4>
                <InputField
                  label="爱发电 plan_id"
                  containerClassName="min-w-0 max-md:col-span-full"
                  value={config.tiers[tier].planId}
                  placeholder="留空表示尚未接入"
                  disabled={busy}
                  onValueChange={(nextValue) =>
                    updateTier(tier, { planId: nextValue })
                  }
                />

                <InputField
                  label="最低金额（分）"
                  type="number"
                  min={1}
                  value={config.tiers[tier].minimumAmountFen}
                  disabled={busy}
                  onValueChange={(nextValue) =>
                    updateTier(tier, {
                      minimumAmountFen: Number(nextValue),
                    })
                  }
                />

                <InputField
                  label="每月声望"
                  type="number"
                  min={0}
                  value={config.tiers[tier].reputationPerMonth}
                  disabled={busy}
                  onValueChange={(nextValue) =>
                    updateTier(tier, {
                      reputationPerMonth: Number(nextValue),
                    })
                  }
                />
              </div>
            ))}
        </div>
      </section>
      <section className="border-ink/10 border-t pt-6">
        <h3 className="text-lg">订阅每日物资</h3>
        <div className="mt-3">
          <SubscriptionPlansSection
            plans={plans}
            disabled={busy || !config}
            onChange={setPlans}
          />
        </div>
      </section>
      <div className="flex gap-4">
        <Button
          variant="primary"
          disabled={busy || !config}
          onClick={() => void save()}
        >
          保存方案
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void sponsorshipRequest('/api/admin/sponsorship/ping', {
              method: 'POST',
            })
              .then(() => onNotice('爱发电连接正常'))
              .catch((error) =>
                onNotice(error instanceof Error ? error.message : '连接失败'),
              )
          }
        >
          测试连接
        </Button>
      </div>
    </div>
  );
}
