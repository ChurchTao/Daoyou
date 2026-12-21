import { MeritStamp } from '@app/components/feature/merit/MeritStamp';
import { useRecoveryClock } from '@app/lib/resources/recoveryClock';
import type { SubscriptionCalendar } from '@daoyou/contracts/sponsorship';
import type { ReactNode } from 'react';

const expiry = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const DAY_MS = 86_400_000;

function RemainingTime({ ms }: { ms: number | null }) {
  if (ms === null) return <span className="text-teal text-xs">永久有效</span>;
  const days = Math.floor(ms / DAY_MS);
  return (
    <span
      className={
        days < 3 ? 'text-crimson text-xs' : 'text-ink-secondary text-xs'
      }
    >
      {days < 1 ? '不足' : '剩余'}{' '}
      <span className={days < 3 ? 'font-mono' : 'text-teal font-mono'}>
        {Math.max(1, days)}
      </span>{' '}
      天
    </span>
  );
}

export function SubscriptionOverview({
  calendar,
  children,
}: {
  children: ReactNode;
  calendar: SubscriptionCalendar;
}) {
  const { today, grantDates } = calendar;
  const now = useRecoveryClock(
    calendar.plans.some((plan) => plan.endsAt !== null),
  );
  const plans = calendar.plans.flatMap((plan) => {
    const remaining = plan.endsAt ? Date.parse(plan.endsAt) - now : null;
    return remaining !== null && remaining <= 0 ? [] : [{ ...plan, remaining }];
  });
  const [year, month, day] = today.split('-').map(Number);
  const offset = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const granted = new Set(grantDates.map((date) => Number(date.slice(-2))));

  return (
    <div className="grid items-start gap-y-3 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)] md:gap-x-10 max-lg:[body:has(.game-floating-dock[data-edge=left])_&]:pl-12 max-lg:[body:has(.game-floating-dock[data-edge=right])_&]:pr-12">
      <section aria-label="当前订阅">
        <div className="border-ink/20 flex items-baseline justify-between border-b pb-2">
          <h3 className="font-semibold tracking-widest">当前订阅</h3>
          {plans.some((plan) => plan.endsAt) && (
            <span className="text-ink-secondary text-xs">到期时间（北京）</span>
          )}
        </div>
        {plans.length ? (
          <ul className="divide-ink/10 divide-y">
            {plans.map((plan) => (
              <li
                key={plan.id}
                className="flex items-center gap-2 py-2 md:py-3"
              >
                {plan.tier && (
                  <MeritStamp tier={plan.tier} className="size-7 shrink-0" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium break-words">
                    {plan.name}
                  </span>
                  <RemainingTime ms={plan.remaining} />
                </div>
                {plan.endsAt && (
                  <time
                    dateTime={plan.endsAt}
                    className="text-ink-secondary shrink-0 font-mono text-sm tracking-tight"
                  >
                    {expiry.format(new Date(plan.endsAt))}
                  </time>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-secondary pt-3 text-sm">暂无生效中的订阅</p>
        )}
      </section>
      <section
        aria-label="本月发放日历"
        className="md:col-start-2 md:row-span-2 md:row-start-1"
      >
        <div className="border-ink/20 flex items-baseline justify-between border-b pb-2">
          <h3 className="font-semibold tracking-widest">每日奖励发放</h3>
          <span className="text-ink-secondary text-sm">
            <span className="font-mono">{year}</span> 年{' '}
            <span className="font-mono">{month}</span> 月
          </span>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1 text-center">
          {Array.from('日一二三四五六', (weekday) => (
            <span key={weekday} className="text-ink-secondary pb-1 text-xs">
              {weekday}
            </span>
          ))}
          {Array.from({ length }, (_, index) => {
            const n = index + 1;
            return (
              <div
                key={n}
                style={
                  index === 0 ? { gridColumnStart: offset + 1 } : undefined
                }
                aria-current={n === day ? 'date' : undefined}
                className="flex h-9 flex-col items-center justify-center md:h-10"
              >
                <span className="font-mono text-sm leading-4">{n}</span>
                <span className="text-teal h-4 text-sm leading-4">
                  {granted.has(n) && (
                    <>
                      <span aria-hidden="true">✓</span>
                      <span className="sr-only">已发放</span>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </section>
      {children && (
        <div className="md:col-start-1 md:row-start-2 md:self-end">
          {children}
        </div>
      )}
    </div>
  );
}
