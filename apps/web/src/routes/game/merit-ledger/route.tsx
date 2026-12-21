import { Switch } from '@app/components/design-system/choices';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { GameSceneFrame } from '@app/components/game-shell';
import { apiFetch } from '@app/lib/api/fetch';
import type { SubscriptionCalendar } from '@daoyou/contracts/sponsorship';

import {
  useCultivatorIdentity,
  usePlayerMailSummary,
} from '@app/lib/resources/player';
import {
  SPONSORSHIP_TIER_META,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MeritOffer } from './components/MeritOffer';
import { MeritWall, type MeritPublicRow } from './components/MeritWall';
import { SubscriptionOverview } from './components/SubscriptionOverview';
import type { MeritClientConfig } from './components/meritTypes';

type Tab = 'mine' | 'world' | 'support';
type MeritState = {
  profile: { isPublic: boolean } | null;
  pending: { id: string; tier: SponsorshipTierId }[];
  calendar: SubscriptionCalendar;
};

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error ?? '暂时无法读取功德簿，请稍后重试。');
  return data as T;
}

async function fetchWorld(): Promise<MeritPublicRow[]> {
  const pageSize = 50;
  const first = await readJson<{ items: MeritPublicRow[]; total: number }>(
    await apiFetch(`/api/sponsorship/public?page=1&pageSize=${pageSize}`),
  );
  const totalPages = Math.ceil(first.total / pageSize);
  const remaining = await Promise.all(
    Array.from({ length: totalPages - 1 }, async (_, index) =>
      readJson<{ items: MeritPublicRow[]; total: number }>(
        await apiFetch(
          `/api/sponsorship/public?page=${index + 2}&pageSize=${pageSize}`,
        ),
      ),
    ),
  );
  return [first, ...remaining].flatMap((page) => page.items);
}

export default function MeritLedgerPage() {
  const { add: addToast } = Toast.useToastManager();
  const mailSummary = usePlayerMailSummary();
  const identity = useCultivatorIdentity();
  const [tab, setTab] = useState<Tab>('mine');
  const [config, setConfig] = useState<MeritClientConfig | null>(null);
  const [mine, setMine] = useState<MeritState | null>(null);
  const [world, setWorld] = useState<MeritPublicRow[]>([]);
  const [listingOverride, setPublicListing] = useState<boolean>();
  const publicListing = listingOverride ?? mine?.profile?.isPublic ?? true;
  const [claimCode, setClaimCode] = useState('');
  const [pendingCheckoutUrl, setPendingCheckoutUrl] = useState<string | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const pollingGeneration = useRef(0);

  const [savingVisibility, setSavingVisibility] = useState(false);
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const id = ++requestId.current;
    const next = await readJson<MeritState>(
      await apiFetch('/api/sponsorship/me'),
    );
    if (id === requestId.current) setMine(next);
  }, []);

  useEffect(() => {
    const refresh = () =>
      void load().catch(() =>
        addToast({ title: '功德簿加载失败', type: 'danger' }),
      );
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load, addToast]);

  const today = mine?.calendar?.today;
  useEffect(() => {
    if (!today) return;
    const midnight = Date.parse(today + 'T00:00:00+08:00') + 86400000;
    const timer = window.setTimeout(
      () => {
        void load().catch(() =>
          addToast({ title: '日历刷新失败', type: 'danger' }),
        );
      },
      Math.max(1000, midnight - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [today, load, addToast]);

  useEffect(() => {
    let active = true;
    const failed = () => {
      if (active) addToast({ title: '功德簿加载失败', type: 'danger' });
    };
    if (tab === 'world')
      void fetchWorld()
        .then((rows) => {
          if (active) setWorld(rows);
        })
        .catch(failed);
    if (tab === 'support')
      void apiFetch('/api/sponsorship/config')
        .then(readJson<MeritClientConfig>)
        .then((value) => {
          if (active) setConfig(value);
        })
        .catch(failed);
    return () => {
      active = false;
    };
  }, [tab, addToast]);

  useEffect(
    () => () => {
      pollingGeneration.current += 1;
    },
    [],
  );

  const updateVisibility = async (checked: boolean) => {
    if (!mine?.profile || savingVisibility) return;
    setSavingVisibility(true);
    try {
      await readJson(
        await apiFetch('/api/sponsorship/me/visibility', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ isPublic: checked }),
        }),
      );
      setMine((current) =>
        current?.profile
          ? { ...current, profile: { ...current.profile, isPublic: checked } }
          : current,
      );
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '公开设置更新失败',
        type: 'danger',
      });
    } finally {
      setSavingVisibility(false);
    }
  };

  const claim = async () => {
    if (!claimCode.trim()) return;
    setBusy(true);
    try {
      await readJson(
        await apiFetch('/api/sponsorship/claims', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: claimCode.trim(), publicListing }),
        }),
      );
      setClaimCode('');
      await load();
      await mailSummary.reload();
      setTab('mine');
      addToast({ title: '功德已归入当前角色，回馈已结算', type: 'success' });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '认领失败',
        type: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const checkout = async (tier: SponsorshipTierId) => {
    const generation = ++pollingGeneration.current;
    setBusy(true);
    try {
      const intent = await readJson<{ id: string; checkoutUrl: string }>(
        await apiFetch('/api/sponsorship/checkout-intents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tier, publicListing }),
        }),
      );
      setPendingCheckoutUrl(intent.checkoutUrl);
      window.open(intent.checkoutUrl, '_blank', 'noopener,noreferrer');
      addToast({
        title: '已发起爱发电支付；若窗口未打开，请点击页面中的备用链接',
      });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 3_000));
        if (pollingGeneration.current !== generation) return;
        const status = await readJson<{ status: string }>(
          await apiFetch(`/api/sponsorship/checkout-intents/${intent.id}`),
        );
        if (status.status === 'fulfilled') {
          setPendingCheckoutUrl(null);
          await load();
          await mailSummary.reload();
          setTab('mine');
          const reputation = config?.tiers[tier].reputationPerMonth ?? 0;
          addToast({
            title:
              reputation > 0
                ? '功德已记，声望已按订阅月数入账'
                : '功德已记，谢信已送至传音',
            type: 'success',
          });
          return;
        }
      }
      addToast({
        title: '暂未收到支付结果；订单仍会由后台继续核对，无需重复支付',
        type: 'warning',
      });
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '发起支持失败',
        type: 'danger',
      });
    } finally {
      if (pollingGeneration.current === generation) setBusy(false);
    }
  };

  return (
    <GameSceneFrame
      variant="default"
      identityOverride={{ label: '功德簿', summary: '' }}
      contentClassName="!mt-3"
    >
      <Tabs.Root
        value={tab}
        onValueChange={(value: Tab) => {
          if (value === 'support') setPublicListing(undefined);
          setTab(value);
        }}
      >
        <TabStrip
          label="功德簿"
          options={[
            { value: 'mine', label: '我的功德' },
            { value: 'world', label: '天下功德' },
            { value: 'support', label: '续添功德' },
          ]}
          className="mb-4"
        />
        <Tabs.Panel value="mine" className="space-y-6">
          {mine?.calendar && (
            <SubscriptionOverview calendar={mine.calendar}>
              {mine.profile && (
                <label className="border-ink/15 flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t text-sm">
                  在天下功德中留名
                  <Switch
                    checked={mine.profile.isPublic}
                    disabled={savingVisibility}
                    onCheckedChange={(checked) =>
                      void updateVisibility(checked)
                    }
                  />
                </label>
              )}
            </SubscriptionOverview>
          )}
          {mine?.pending.length ? (
            <section className="border-crimson/35 bg-crimson/[0.025] border-l-2 px-4 py-3">
              <p className="text-sm font-medium">待确认的订单</p>
              {mine.pending.map((item) => (
                <p key={item.id} className="text-ink-secondary mt-1 text-xs">
                  {SPONSORSHIP_TIER_META[item.tier].name} · 已付款请勿重复支付
                </p>
              ))}
            </section>
          ) : null}
        </Tabs.Panel>
        <Tabs.Panel value="world">
          <MeritWall rows={world} />
        </Tabs.Panel>
        <Tabs.Panel value="support">
          <MeritOffer
            recipientName={identity.data?.cultivator.name ?? '当前角色'}
            config={config}
            busy={busy || !mine}
            publicListing={publicListing}
            claimCode={claimCode}
            pendingCheckoutUrl={pendingCheckoutUrl}
            onPublicListing={setPublicListing}
            onClaimCode={(value) => setClaimCode(value.toUpperCase())}
            onClaim={() => void claim()}
            onCheckout={(tier) => void checkout(tier)}
          />
        </Tabs.Panel>
      </Tabs.Root>
    </GameSceneFrame>
  );
}
