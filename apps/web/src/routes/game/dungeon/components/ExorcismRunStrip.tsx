import { cn } from '@app/lib/cn';
import type { ExorcismRunState } from '@daoyou/game-domain/dungeon/exorcism';
import { EXORCISM_STAGES } from './exorcismView';

/** 四场进度：一串印章。已胜的落朱砂，当前这场描墨，后面的淡出。 */
export function ExorcismTrack({
  run,
  finished = false,
  label = '本局进度',
}: {
  run: Pick<ExorcismRunState, 'wins'>;
  /** 没有“当前这场”：本局已结束，或开局前的示意。 */
  finished?: boolean;
  label?: string;
}) {
  return (
    <ol className="flex items-center" aria-label={label}>
      {EXORCISM_STAGES.map((name, index) => {
        const done = index < run.wins;
        const current = !finished && index === run.wins;
        return (
          <li key={name} className="flex items-center">
            {index > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'w-3 border-t border-dashed md:w-5',
                  done || current ? 'border-crimson/60' : 'border-ink/25',
                )}
              />
            ) : null}
            <span
              aria-current={current ? 'step' : undefined}
              className={cn(
                'font-heading flex size-10 items-center justify-center text-sm leading-none md:size-11 md:text-base',
                done && 'bg-crimson text-on-crimson -rotate-3',
                current && 'border-ink text-ink border-2',
                !done && !current && 'border-ink/25 text-ink/45 border',
              )}
            >
              {name}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
