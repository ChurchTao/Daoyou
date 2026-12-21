import { Button } from '@app/components/design-system/button';
import { ChoiceButton, Switch } from '@app/components/design-system/choices';
import { InputField } from '@app/components/design-system/input';
import { GameIcon } from '@app/components/ui/GameIcon';

import {
  SPONSORSHIP_TIER_IDS,
  SPONSORSHIP_TIER_META,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import { useState } from 'react';
import { MeritRewardList } from './MeritRewardList';
import { MeritTierCard } from './MeritTierCard';
import type { MeritClientConfig } from './meritTypes';

export function MeritOffer({
  config,
  recipientName,
  busy,
  publicListing,
  claimCode,
  pendingCheckoutUrl,
  onPublicListing,
  onClaimCode,
  onClaim,
  onCheckout,
}: {
  config: MeritClientConfig | null;
  recipientName: string;
  busy: boolean;
  publicListing: boolean;
  claimCode: string;
  pendingCheckoutUrl: string | null;
  onPublicListing: (checked: boolean) => void;
  onClaimCode: (value: string) => void;
  onClaim: () => void;
  onCheckout: (tier: SponsorshipTierId) => void;
}) {
  const [picked, setPicked] = useState<SponsorshipTierId | null>(null);
  const selected =
    picked ??
    SPONSORSHIP_TIER_IDS.find((tier) => config?.tiers[tier].configured) ??
    'faint_light';
  const offer = config?.tiers[selected];
  const reputation = offer?.reputationPerMonth ?? 0;
  const supply = offer?.supply ?? null;

  return (
    <div className="space-y-4">
      {pendingCheckoutUrl && (
        <p className="border-crimson/35 bg-crimson/[0.025] border-l-2 px-4 py-3 text-sm">
          支付窗口未打开？
          <a
            className="ml-2 underline"
            href={pendingCheckoutUrl}
            target="_blank"
            rel="noreferrer"
          >
            点击此处继续前往爱发电
          </a>
        </p>
      )}
      {!config?.enabled ? (
        <p className="text-ink-secondary text-sm">
          暂未开放结缘，仍可使用认领码。
        </p>
      ) : null}
      <div className="grid items-start gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
          {SPONSORSHIP_TIER_IDS.map((tier) => (
            <ChoiceButton
              key={tier}
              pressed={tier === selected}
              onPressedChange={() => setPicked(tier)}
            >
              {SPONSORSHIP_TIER_META[tier].name}
            </ChoiceButton>
          ))}
        </div>
        <MeritTierCard
          tier={selected}
          action={
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button
                variant="outline"
                className="!px-0 !text-current"
                disabled={busy || !config?.enabled || !offer?.configured}
                onClick={() => onCheckout(selected)}
              >
                落印结缘
              </Button>
              <label className="flex items-center gap-2 text-xs leading-5">
                <Switch
                  checked={publicListing}
                  disabled={busy}
                  onCheckedChange={(checked) => onPublicListing(checked)}
                />
                公开留名
              </label>
            </div>
          }
        >
          <div className="space-y-2">
            <p className="text-sm">为「{recipientName}」结缘</p>
            <div>
              <p className="text-xs tracking-[0.14em] opacity-60">结缘即得</p>
              <p className="mt-1">
                <GameIcon value="🏵️" /> 声望
                <span className="font-mono font-semibold tracking-tight">
                  {' '}
                  {reputation.toLocaleString('zh-CN')}
                </span>
                <span className="opacity-75"> / 月</span>
              </p>
            </div>
            {supply && supply.dailyRewards.length > 0 ? (
              <div>
                <p className="text-xs tracking-[0.14em] opacity-60">每日回馈</p>
                <div className="mt-2">
                  <MeritRewardList rewards={supply.dailyRewards} />
                </div>
                <p className="mt-2 text-xs opacity-75">
                  每月 31 天，同档续期。每日上线后，记得去传音领取最高档回馈。
                </p>
              </div>
            ) : null}
          </div>
        </MeritTierCard>
      </div>
      <section className="border-ink/20 grid items-end gap-4 border-t border-dashed pt-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <InputField
          label="站外订单认领码"
          value={claimCode}
          onValueChange={onClaimCode}
          placeholder="爱发电私信中的认领码"
          disabled={busy}
        />
        <Button
          variant="outline"
          loading={busy}
          disabled={!claimCode.trim()}
          onClick={onClaim}
        >
          认领至当前角色
        </Button>
      </section>
    </div>
  );
}
