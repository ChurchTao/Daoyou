import { InfoPopover } from '@app/components/design-system/popover';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import { getConditionStatusTemplate } from '@daoyou/game-rules/condition';
import type { ReactNode } from 'react';
import { RoundCultivatorAvatar } from './CultivatorAvatar';
import {
  getPillToxicityEffectDetails,
  getStatusEffectDetails,
} from './persistentStatusDetails';
import type { CultivatorDisplayProjection } from './useCultivatorDisplayProjection';

function StatusIcon({
  name,
  icon,
  children,
}: {
  name: string;
  icon: string;
  children: ReactNode;
}) {
  return (
    <InfoPopover
      label={name}
      triggerClassName="group inline-grid size-11 shrink-0 cursor-help place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-crimson"
      triggerContent={
        <span className="border-ink/15 bg-paper-2/60 group-hover:border-ink/40 group-focus-visible:border-crimson grid size-8 place-items-center rounded-full border">
          <GameIcon value={icon} className="text-xl" />
        </span>
      }
    >
      <p className="font-semibold">{name}</p>
      {children}
    </InfoPopover>
  );
}

export function CultivatorVitals({
  projection,
  showPortrait = false,
}: {
  projection: CultivatorDisplayProjection;
  showPortrait?: boolean;
}) {
  const { display, cultivator, recovery, now } = projection;
  const { condition } = cultivator;
  return (
    <div
      data-guide="cultivator.vitals"
      className={showPortrait ? 'space-y-1.5' : 'space-y-3'}
    >
      <div className="flex items-center gap-4">
        {showPortrait && (
          <RoundCultivatorAvatar
            name={cultivator.name}
            gender={cultivator.gender}
            avatarId={cultivator.avatarId}
            size="96"
            className="size-16"
          />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          {(['hp', 'mp'] as const).map((key) => {
            const resource = display.resources[key];
            const label = key === 'hp' ? '气血' : '法力';
            return (
              <div key={key}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-ink-secondary">{label}</span>
                  <span className="font-mono">
                    {Math.floor(resource.current)} / {Math.floor(resource.max)}
                  </span>
                </div>
                <div
                  className="bg-battle-faint mt-1 h-1 overflow-hidden rounded-full"
                  role="progressbar"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={Math.floor(resource.max)}
                  aria-valuenow={Math.floor(resource.current)}
                >
                  <div
                    className={
                      key === 'hp'
                        ? 'bg-resource-hp h-full'
                        : 'bg-resource-mp h-full'
                    }
                    style={{ width: `${resource.percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <section
        aria-label="当前状态"
        className={cn(
          'flex items-center gap-2',
          !showPortrait && 'border-ink/15 border-t border-dashed pt-2',
        )}
      >
        <h3 className="shrink-0 text-sm font-semibold">当前状态</h3>
        <div className="flex min-w-0 overflow-x-auto">
          {condition.gauges.pillToxicity > 0 && (
            <StatusIcon name="丹毒" icon="⚗️">
              {getPillToxicityEffectDetails(
                condition,
                cultivator.pre_heaven_fates,
              ).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </StatusIcon>
          )}
          {condition.statuses.map((status, index) => {
            const template = getConditionStatusTemplate(status.key);
            return (
              <StatusIcon
                key={`${status.key}:${index}`}
                name={template?.name ?? status.key}
                icon={template?.display.icon ?? '💫'}
              >
                {template?.description && <p>{template.description}</p>}
                {status.duration.kind === 'time' &&
                status.duration.expiresAt ? (
                  <p>
                    剩余约{' '}
                    <span className="font-mono">
                      {Math.max(
                        1,
                        Math.ceil(
                          (Date.parse(status.duration.expiresAt) -
                            now.getTime()) /
                            60000,
                        ),
                      )}
                    </span>{' '}
                    分钟
                  </p>
                ) : null}
                {status.usesRemaining !== undefined ? (
                  <p>
                    剩余{' '}
                    <span className="font-mono">{status.usesRemaining}</span> 次
                  </p>
                ) : null}
                {getStatusEffectDetails(status).map((line) => (
                  <p key={line} className="text-ink-secondary">
                    {line}
                  </p>
                ))}
              </StatusIcon>
            );
          })}
          <StatusIcon name="自然恢复" icon="🌱">
            {(['hp', 'mp'] as const).map((key) => {
              const value = recovery[key];
              return (
                <p key={key} className="text-ink-secondary">
                  {key === 'hp' ? '气血' : '法力'}：
                  {value.isFull ? (
                    '已满'
                  ) : value.perHour > 0 ? (
                    <>
                      每小时约{' '}
                      <span className="font-mono">
                        {Number(value.perHour.toFixed(1))}
                      </span>
                      {value.timeToFullMs !== null ? (
                        <>
                          ，约{' '}
                          <span className="font-mono">
                            {Math.ceil(value.timeToFullMs / 60000)}
                          </span>{' '}
                          分钟回满
                        </>
                      ) : null}
                    </>
                  ) : (
                    '恢复暂停'
                  )}
                </p>
              );
            })}
          </StatusIcon>
        </div>
      </section>
    </div>
  );
}
